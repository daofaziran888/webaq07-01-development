import { describe, expect, it } from 'vitest'

import {
  allocateBagClaim,
  buildPublicHtml,
  buildPublicView,
  bringReceiptToHandover,
  closeBatch,
  closeHandover,
  createClaimOrder,
  getHandoverView,
  recognizeLegacyVoucher,
  registerBatch,
  submitJointDunning,
} from '../domain'
import { buildSeedState } from '../seed'

const AT = '2026-12-11 21:10'
const HD = 'HD-261211-02'
const RCP = 'PZ-261211-01'
const VOUCHER = 'JT-20251108-07'
const HIST = 'PC-2025-Q4-H'

function fresh() {
  return buildSeedState('2026-12-11T20:30:00')
}

describe('回收差额台剧本：初始口径', () => {
  it('当前两批同卷各有 20 份账面缺口，未分袋纸据 20 份待认领', () => {
    const state = fresh()
    const view = getHandoverView(state, HD)!
    expect(view).not.toBeNull()
    expect(view.lines.map((l) => [l.batch.code, l.batch.printed, l.batch.confirmedReturned, l.pendingReturn])).toEqual([
      ['PC-2612-A', 40, 20, 20],
      ['PC-2612-B', 30, 10, 20],
    ])
    expect(view.bookGapTotal).toBe(40)
    expect(view.pools).toHaveLength(0) // 纸据尚未带入交接单
    expect(state.receipts[0]).toMatchObject({ id: RCP, qty: 20, claimedQty: 0, bagged: false })
    expect(state.legacyVouchers[0]).toMatchObject({ id: VOUCHER, qty: 20, batchCode: '', recognizedTo: null })
  })

  it('纸据带入后，交接单分列已到站 20 / 待回 40 / 待认领 20，联合净催收为 20 而不是 40', () => {
    let state = fresh()
    const brought = bringReceiptToHandover(state, HD, RCP, AT)
    expect(brought.result.ok).toBe(true)
    state = brought.state

    const view = getHandoverView(state, HD)!
    expect(view.arrivedTotal).toBe(20)
    expect(view.pendingClaimTotal).toBe(20)
    expect(view.bookGapTotal).toBe(40)
    // 关键防错：已到站 20 只抵减一次 => 40 - 20 = 20；
    // 若把已到站当作未回，会得到错误的 40。
    expect(view.jointDunningQty).toBe(20)
    expect(view.openItems.some((i) => i.includes('PC-2612-A') && i.includes('待回 20'))).toBe(true)
    expect(view.openItems.some((i) => i.includes(RCP) && i.includes('待按袋认领'))).toBe(true)
  })
})

describe('步骤一：登记 40 印 40 回 => 公开差额为零、交接单无续办', () => {
  it('登记平衡批次返回无续办文案，公开投影待确认=0', () => {
    const state = fresh()
    const out = registerBatch(
      state,
      { code: 'PC-2609-ZERO', paperNo: 'SJ-2026-09', unit: '宁海中学', alias: '核班', printed: 40, returned: 40 },
      AT,
    )
    expect(out.result.ok).toBe(true)
    expect(out.result.message).toContain('差额为 0')
    expect(out.result.message).toContain('无续办事项')
    const row = buildPublicView(out.state).rows.find((r) => r.batchCode === 'PC-2609-ZERO')!
    expect(row).toMatchObject({ printed: 40, confirmed: 40, pending: 0, statusText: '差额为零' })
  })

  it('回收超过印制、批次代号重复均被拒绝', () => {
    const state = fresh()
    expect(registerBatch(state, { code: 'X1', paperNo: 'P', unit: 'U', printed: 10, returned: 11 }, AT).result.ok).toBe(false)
    expect(registerBatch(state, { code: 'PC-2612-A', paperNo: 'SJ-2026-12', unit: 'U', printed: 1 }, AT).result.ok).toBe(false)
  })
})

describe('步骤二路径 A：联合交接承认到货 => 只发出一笔 20 份联合催收', () => {
  it('提交后仅有一笔联合催收单、数量 20；重复提交被拦截；欠份批次不能结批', () => {
    let state = fresh()
    state = bringReceiptToHandover(state, HD, RCP, AT).state

    const submit = submitJointDunning(state, HD, AT)
    expect(submit.result.ok).toBe(true)
    expect(submit.order).toMatchObject({ type: '联合催收', qty: 20, handoverId: HD, status: '已发出' })
    expect(submit.result.message).toContain('一笔 20 份')
    // 审计文案必须写对反事实：正确净催 20；把到站 20 当未回的错误口径是账面缺口 40，而不是 60
    expect(submit.order!.summary).toContain('净催 20 份')
    expect(submit.order!.summary).toContain('错误催讨 40 份')
    expect(submit.order!.summary).not.toContain('60')
    state = submit.state

    const dunnings = state.orders.filter((o) => o.type === '联合催收')
    expect(dunnings).toHaveLength(1)
    expect(dunnings.reduce((s, o) => s + o.qty, 0)).toBe(20)
    expect(state.orders.some((o) => o.qty === 40)).toBe(false)

    // 同一交接单再次提交 => 拒绝，不重复催收
    const again = submitJointDunning(state, HD, AT)
    expect(again.result.ok).toBe(false)
    expect(again.result.message).toContain('不得重复催收')

    // 纸据仍未分袋认领；两个欠 20 的批次都不允许结批（旧 PASS 不能结批）
    expect(closeBatch(state, 'PC-2612-A', AT).result.ok).toBe(false)
    expect(closeBatch(state, 'PC-2612-B', AT).result.ok).toBe(false)
    expect(state.receipts[0].jointAcknowledged).toBe(true)
    expect(state.receipts[0].claimedQty).toBe(0)
  })
})

describe('步骤二路径 B：两批分别保留未结 => 先发 20 份补认领单，不发催收', () => {
  it('补认领单数量 20 且无催收单；随后按袋认领 20 到北校批', () => {
    let state = fresh()
    state = bringReceiptToHandover(state, HD, RCP, AT).state

    const claim = createClaimOrder(state, HD, AT)
    expect(claim.result.ok).toBe(true)
    expect(claim.order).toMatchObject({ type: '补认领单', qty: 20, status: '待按袋认领', targetBatchCodes: [] })
    state = claim.state
    expect(state.orders.filter((o) => o.type === '联合催收')).toHaveLength(0)
    expect(state.orders.filter((o) => o.type === '补认领单')).toHaveLength(1)

    const duplicate = createClaimOrder(state, HD, AT)
    expect(duplicate.result.ok).toBe(false)

    const alloc = allocateBagClaim(
      state,
      { receiptId: RCP, bagCode: 'DAI-2612-01', batchCode: 'PC-2612-A', qty: 20 },
      AT,
    )
    expect(alloc.result.ok).toBe(true)
    state = alloc.state

    const a = state.batches.find((b) => b.code === 'PC-2612-A')!
    const b = state.batches.find((x) => x.code === 'PC-2612-B')!
    expect(a.confirmedReturned).toBe(40) // 20 账目 + 20 按袋认领
    expect(a.printed - a.confirmedReturned).toBe(0)
    expect(b.confirmedReturned).toBe(10)
    expect(b.printed - b.confirmedReturned).toBe(20)
    expect(state.receipts[0].claimedQty).toBe(20) // 20 只计一次
    expect(state.bagClaims).toHaveLength(1)
    expect(state.orders.find((o) => o.type === '补认领单')?.status).toBe('已结清')

    // 纸据余量为 0，再认领被拒绝
    const extra = allocateBagClaim(
      state,
      { receiptId: RCP, bagCode: 'DAI-X', batchCode: 'PC-2612-B', qty: 1 },
      AT,
    )
    expect(extra.result.ok).toBe(false)
  })
})

describe('步骤三：按袋认领 + 旧凭条补认历史 => 各计一次，当前待回总量 20', () => {
  it('完整路径 A 链路上的最终数量与隔离性', () => {
    let state = fresh()
    state = bringReceiptToHandover(state, HD, RCP, AT).state
    state = submitJointDunning(state, HD, AT).state
    state = allocateBagClaim(
      state,
      { receiptId: RCP, bagCode: 'DAI-2612-01', batchCode: 'PC-2612-A', qty: 20 },
      AT,
    ).state

    // 补认前：当前待回 = 北 0 + 东 20 = 20
    let view = getHandoverView(state, HD)!
    expect(view.lines.map((l) => [l.batch.code, l.pendingReturn, l.arrivedClaimed])).toEqual([
      ['PC-2612-A', 0, 20],
      ['PC-2612-B', 20, 0],
    ])
    expect(view.bookGapTotal).toBe(20)

    // 打开旧台账凭条，补认至有凭证的历史批次
    const rec = recognizeLegacyVoucher(state, VOUCHER, HIST, AT)
    expect(rec.result.ok).toBe(true)
    state = rec.state

    const hist = state.historicalBatches.find((h) => h.code === HIST)!
    expect(hist.confirmedReturned).toBe(120) // 100 + 凭条归还 20，只加一次
    expect(state.legacyVouchers[0].recognizedTo).toBe(HIST)

    // 重复补认被拒绝
    expect(recognizeLegacyVoucher(state, VOUCHER, HIST, AT).result.ok).toBe(false)

    // 重开当前两批：历史归还量没有混入；到站认领量与历史归还量各计一次；当前待回总量仍为 20
    view = getHandoverView(state, HD)!
    expect(view.bookGapTotal).toBe(20)
    const publicView = buildPublicView(state)
    expect(publicView.totals.pending).toBe(20)
    // 北批确认 40（原账目 20 + 按袋认领 20）+ 东批 10 = 50；历史批次补认不进入当前公示
    expect(publicView.totals.confirmed).toBe(50)
    expect(publicView.rows.map((r) => [r.batchCode, r.confirmed, r.pending])).toEqual([
      ['PC-2612-A', 40, 0],
      ['PC-2612-B', 10, 20],
    ])

    // 北批差额为零可结批；东批仍欠 20；整单因东批与未核销催收单不能结
    expect(closeBatch(state, 'PC-2612-A', AT).result.ok).toBe(true)
    expect(closeBatch(state, 'PC-2612-B', AT).result.ok).toBe(false)
    const sheetClose = closeHandover(state, HD, AT)
    expect(sheetClose.result.ok).toBe(false)
    expect(sheetClose.result.message).toContain('PC-2612-B')
  })

  it('公开投影与下载 HTML 只含批次代号和数量，不含领用单位/销毁日期/学校/接收站', () => {
    let state = fresh()
    state = bringReceiptToHandover(state, HD, RCP, AT).state
    state = submitJointDunning(state, HD, AT).state
    state = allocateBagClaim(
      state,
      { receiptId: RCP, bagCode: 'DAI-2612-01', batchCode: 'PC-2612-A', qty: 20 },
      AT,
    ).state
    state = recognizeLegacyVoucher(state, VOUCHER, HIST, AT).state

    const view = buildPublicView(state, '2026-12-11 21:20')
    const json = JSON.stringify(view)
    expect(json).not.toContain('北辰中学')
    expect(json).not.toContain('东澜中学')
    expect(json).not.toContain('清和中学')
    expect(json).not.toContain('城北回收接收站')
    expect(json).not.toContain('领用单位')
    expect(json).not.toContain('销毁日期')

    const html = buildPublicHtml(view)
    expect(html).toContain('PC-2612-A')
    expect(html).toContain('PC-2612-B')
    expect(html).toContain('SJ-2026-12')
    expect(html).toContain('印制回收数量对账公示')
    for (const forbidden of ['领用单位', '销毁日期', '北辰中学', '东澜中学', '清和中学', '城北回收接收站', '岑岭']) {
      expect(html).not.toContain(forbidden)
    }
    // 最终待确认 20 以数字单元格出现在汇总卡
    expect(html).toContain('>20<')
  })
})
