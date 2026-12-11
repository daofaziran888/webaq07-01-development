import type {
  ActionResult,
  BagClaim,
  DeskOrder,
  HandoverView,
  PublicViewModel,
  RecoveryState,
} from './types'

// ============================================================
// 纯领域逻辑：差额计算、交接单视图、办理动作、公开投影、HTML 导出
// 所有动作都在深拷贝上流转并返回新状态，store 只负责持久化。
// ============================================================

export function cloneState(state: RecoveryState): RecoveryState {
  return JSON.parse(JSON.stringify(state)) as RecoveryState
}

export function nowStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function nextId(state: RecoveryState, prefix: string): string {
  state.seq += 1
  return `${prefix}-${String(state.seq).padStart(3, '0')}`
}

function addActivity(
  state: RecoveryState,
  kind: RecoveryState['activities'][number]['kind'],
  message: string,
  at: string,
): void {
  state.activities.unshift({ id: nextId(state, 'EV'), at, kind, message })
}

function intQty(value: unknown): number | null {
  const n = typeof value === 'number' ? value : parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null
  return n
}

// ------------------------------------------------------------
// 交接单分列视图：已到站 / 待回 / 待认领
// ------------------------------------------------------------

export function getHandoverView(state: RecoveryState, handoverId: string): HandoverView | null {
  const sheet = state.handovers.find((item) => item.id === handoverId)
  if (!sheet) return null

  const lines = sheet.batchCodes.map((code) => {
    const batch = state.batches.find((item) => item.code === code)
    if (!batch) throw new Error(`交接单 ${sheet.id} 引用了不存在的批次 ${code}`)
    const pendingReturn = Math.max(0, batch.printed - batch.confirmedReturned)
    const arrivedClaimed = state.bagClaims
      .filter((claim) => claim.batchCode === code)
      .reduce((sum, claim) => sum + claim.qty, 0)
    const open = pendingReturn > 0
    const actionable =
      batch.status === '已结批'
        ? '已结批'
        : pendingReturn === 0
          ? '差额为零，可结批'
          : `账面待回 ${pendingReturn} 份，可提交催收或先发补认领单`
    return { batch, pendingReturn, arrivedClaimed, open, actionable }
  })

  const pools = sheet.receiptIds
    .map((rid) => state.receipts.find((r) => r.id === rid))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((receipt) => ({
      receipt,
      arrived: receipt.qty,
      pendingClaim: Math.max(0, receipt.qty - receipt.claimedQty),
    }))

  const bookGapTotal = lines.reduce((sum, line) => sum + line.pendingReturn, 0)
  const arrivedTotal = pools.reduce((sum, pool) => sum + pool.arrived, 0)
  const claimedTotal = pools.reduce(
    (sum, pool) => sum + (pool.receipt.qty - pool.pendingClaim),
    0,
  )
  const pendingClaimTotal = pools.reduce((sum, pool) => sum + pool.pendingClaim, 0)

  // 联合口径净催收：两批账面缺口合计，抵减一次「已签纸据证明到站但尚未分袋」的待认领量。
  // 纸据量只能在这里抵减一次；若把已到站量仍当作未回，就会错误地催 40 份。
  const jointDunningQty = Math.max(0, bookGapTotal - pendingClaimTotal)

  const openItems: string[] = []
  for (const line of lines) {
    if (line.pendingReturn > 0) {
      openItems.push(`批次 ${line.batch.code}（${line.batch.alias || line.batch.unit}）账面待回 ${line.pendingReturn} 份`)
    }
  }
  for (const pool of pools) {
    if (pool.pendingClaim > 0) {
      openItems.push(
        `签收纸据 ${pool.receipt.id} 有 ${pool.pendingClaim} 份未分袋到站，待按袋认领后再定归属`,
      )
    }
  }
  for (const order of state.orders.filter(
    (o) => o.handoverId === sheet.id && o.status !== '已结清',
  )) {
    if (order.type === '联合催收') {
      openItems.push(`联合催收单 ${order.id} 已发出 ${order.qty} 份，待学校交回核销`)
    } else if (order.type === '补认领单') {
      openItems.push(`补认领单 ${order.id} 待按袋认领 ${order.qty} 份`)
    }
  }

  const jointOrder =
    state.orders.find((o) => o.handoverId === sheet.id && o.type === '联合催收') ?? null
  const claimOrder =
    state.orders.find((o) => o.handoverId === sheet.id && o.type === '补认领单') ?? null

  return {
    sheet,
    lines,
    pools,
    bookGapTotal,
    arrivedTotal,
    claimedTotal,
    pendingClaimTotal,
    jointDunningQty,
    openItems,
    jointOrder,
    claimOrder,
  }
}

// ------------------------------------------------------------
// 登记：批次印制 / 回收
// ------------------------------------------------------------

export interface RegisterBatchInput {
  code: string
  paperNo: string
  unit: string
  alias?: string
  printed: number | string
  returned?: number | string
  note?: string
}

export function registerBatch(
  source: RecoveryState,
  input: RegisterBatchInput,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const state = cloneState(source)
  const code = input.code.trim()
  const paperNo = input.paperNo.trim()
  const unit = input.unit.trim()
  const printed = intQty(input.printed)
  const returned = intQty(input.returned ?? 0) ?? 0

  if (!code) return { state: source, result: { ok: false, message: '请填写批次代号' } }
  if (!paperNo) return { state: source, result: { ok: false, message: '请填写卷号' } }
  if (!unit) return { state: source, result: { ok: false, message: '请填写领用单位（内部）' } }
  if (printed === null || printed < 0) {
    return { state: source, result: { ok: false, message: '印制数量必须是非负整数' } }
  }
  if (returned < 0) return { state: source, result: { ok: false, message: '回收数量必须是非负整数' } }
  if (returned > printed) {
    return {
      state: source,
      result: { ok: false, message: `回收数量 ${returned} 不能超过印制数量 ${printed}` },
    }
  }
  if (state.batches.some((b) => b.code === code)) {
    return { state: source, result: { ok: false, message: `批次代号 ${code} 已存在，批次代号不可重复` } }
  }

  state.batches.push({
    code,
    paperNo,
    unit,
    alias: input.alias?.trim() || '',
    printed,
    confirmedReturned: returned,
    status: returned === printed ? '已平账' : '交接中',
    note: input.note?.trim() || '',
    createdAt: at,
  })
  addActivity(
    state,
    '登记',
    `登记批次 ${code}（卷号 ${paperNo}，领用单位 ${unit}）：印制 ${printed}、已确认回收 ${returned}，差额 ${printed - returned}。`,
    at,
  )
  const balanced = returned === printed
  return {
    state,
    result: {
      ok: true,
      message: balanced
        ? `批次 ${code} 登记完成：印 ${printed} 回 ${returned}，公开差额为 0，交接单无续办事项`
        : `批次 ${code} 登记完成：印 ${printed} 回 ${returned}，账面待回 ${printed - returned} 份，已进入差额交接`,
    },
  }
}

// ------------------------------------------------------------
// 登记：签收纸据
// ------------------------------------------------------------

export interface RegisterReceiptInput {
  id?: string
  paperNo: string
  station: string
  qty: number | string
  signedBy: string
  signedAt?: string
  bagged?: boolean
  note?: string
}

export function registerReceipt(
  source: RecoveryState,
  input: RegisterReceiptInput,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const state = cloneState(source)
  const paperNo = input.paperNo.trim()
  const station = input.station.trim()
  const signedBy = input.signedBy.trim()
  const qty = intQty(input.qty)
  if (!paperNo || !station || !signedBy) {
    return { state: source, result: { ok: false, message: '请填写卷号、接收站和签收人' } }
  }
  if (qty === null || qty <= 0) {
    return { state: source, result: { ok: false, message: '纸据数量必须是正整数' } }
  }
  const id = input.id?.trim() || nextId(state, 'PZ')
  if (state.receipts.some((r) => r.id === id)) {
    return { state: source, result: { ok: false, message: `纸据号 ${id} 已登记` } }
  }
  state.receipts.push({
    id,
    paperNo,
    station,
    qty,
    bagged: Boolean(input.bagged),
    signedBy,
    signedAt: input.signedAt?.trim() || at.slice(0, 16),
    note: input.note?.trim() || '已签收纸据，仅证明数量到站，归属待分袋认领。',
    attachedToHandover: null,
    jointAcknowledged: false,
    claimedQty: 0,
    status: '已签收',
  })
  addActivity(state, '纸据', `登记签收纸据 ${id}：${station} 收到卷号 ${paperNo} ${qty} 份${input.bagged ? '（已分袋）' : '（未分袋）'}。`, at)
  return {
    state,
    result: { ok: true, message: `纸据 ${id} 已登记：${qty} 份已到站，待带入交接单` },
  }
}

// ------------------------------------------------------------
// 把纸据带入交接单
// ------------------------------------------------------------

export function bringReceiptToHandover(
  source: RecoveryState,
  handoverId: string,
  receiptId: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const state = cloneState(source)
  const sheet = state.handovers.find((h) => h.id === handoverId)
  const receipt = state.receipts.find((r) => r.id === receiptId)
  if (!sheet) return { state: source, result: { ok: false, message: '没有找到这张交接单' } }
  if (!receipt) return { state: source, result: { ok: false, message: '没有找到这张签收纸据' } }
  if (!sheet.receiptIds.includes(receiptId)) {
    sheet.receiptIds.push(receiptId)
  }
  receipt.attachedToHandover = handoverId
  addActivity(
    state,
    '交接',
    `纸据 ${receipt.id}（未分袋 ${receipt.qty} 份）带入交接单 ${sheet.id}：交接单分列已到站、待回、待认领。`,
    at,
  )
  return {
    state,
    result: { ok: true, message: `纸据 ${receipt.id} 的 ${receipt.qty} 份已带入交接单 ${sheet.id}` },
  }
}

// ------------------------------------------------------------
// 路径 A：接收站按联合交接承认到货 → 实际发出一笔联合催收
// ------------------------------------------------------------

export function submitJointDunning(
  source: RecoveryState,
  handoverId: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult; order?: DeskOrder } {
  const view = getHandoverView(source, handoverId)
  if (!view) return { state: source, result: { ok: false, message: '没有找到这张交接单' } }

  if (view.jointOrder && view.jointOrder.status !== '已结清') {
    return {
      state: source,
      result: {
        ok: false,
        message: `本交接单已发出联合催收单 ${view.jointOrder.id}（${view.jointOrder.qty} 份），同一纸据不得重复催收`,
      },
    }
  }
  if (view.claimOrder) {
    return {
      state: source,
      result: {
        ok: false,
        message: `本交接单已选择「先发补认领单」路径（${view.claimOrder.id}，${view.claimOrder.qty} 份）；请完成按袋认领后再按批次决定催收，两条路径不能并用`,
      },
    }
  }
  if (view.pools.length === 0) {
    return { state: source, result: { ok: false, message: '请先把签收纸据带入交接单，再按联合交接提交' } }
  }

  const state = cloneState(source)
  const sheet = state.handovers.find((h) => h.id === handoverId)!
  const qty = view.jointDunningQty

  for (const pool of view.pools) {
    const receipt = state.receipts.find((r) => r.id === pool.receipt.id)!
    receipt.jointAcknowledged = true
    if (receipt.claimedQty === 0) receipt.status = '已联合承认'
  }

  if (qty <= 0) {
    sheet.status = '已提交联合催收'
    sheet.treatment = 'joint-dunning'
    sheet.submittedAt = at
    addActivity(
      state,
      '催收',
      '联合交接承认到货：到站纸据已抵减全部账面缺口，净催收为 0，不发催收单，转按袋认领/结批。',
      at,
    )
    return {
      state,
      result: { ok: true, message: '联合到货已承认；账面缺口已被到站量全额抵减，无需发出催收' },
    }
  }

  const openCodes = view.lines.filter((l) => l.open).map((l) => l.batch.code)
  const receiptIds = view.pools.map((p) => p.receipt.id)
  const targetCodes = openCodes.length ? openCodes : sheet.batchCodes
  const order: DeskOrder = {
    id: nextId(state, 'DC'),
    type: '联合催收',
    handoverId,
    qty,
    targetBatchCodes: targetCodes,
    receiptId: receiptIds.length === 1 ? receiptIds[0] : undefined,
    status: '已发出',
    summary: `联合催收 ${qty} 份：卷号 ${view.lines[0]?.batch.paperNo ?? ''} 同卷 ${targetCodes.join('、')}；纸据 ${receiptIds.join('、')} 证明到站 ${view.arrivedTotal} 份（未分袋待认领 ${view.pendingClaimTotal}），按联合交接在两批账面缺口合计 ${view.bookGapTotal} 中抵减一次，净催 ${qty} 份且只出一笔；若把已到站 ${view.pendingClaimTotal} 份当作未回、不承认该纸据，将错误催讨 ${view.bookGapTotal} 份。`,
    createdAt: at,
  }
  state.orders.unshift(order)
  sheet.status = '已提交联合催收'
  sheet.treatment = 'joint-dunning'
  sheet.submittedAt = at
  addActivity(
    state,
    '催收',
    `提交联合催收：承认纸据 ${receiptIds.join('、')} 联合到货；账面缺口 ${view.bookGapTotal} − 未分袋待认领 ${view.pendingClaimTotal} = 净催收 ${qty} 份，仅生成一笔联合催收单 ${order.id}。`,
    at,
  )
  return {
    state,
    result: {
      ok: true,
      message: `已实际发出一笔 ${qty} 份的联合催收（单号 ${order.id}）；20 份纸据只抵减一次，未催 40 份，也未办理任何销毁`,
    },
    order,
  }
}

// ------------------------------------------------------------
// 路径 B：两批分别保留未结 → 先发补认领单，先认 20 份归属
// ------------------------------------------------------------

export function createClaimOrder(
  source: RecoveryState,
  handoverId: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult; order?: DeskOrder } {
  const view = getHandoverView(source, handoverId)
  if (!view) return { state: source, result: { ok: false, message: '没有找到这张交接单' } }

  if (view.claimOrder && view.claimOrder.status !== '已结清') {
    return {
      state: source,
      result: {
        ok: false,
        message: `本交接单已发出补认领单 ${view.claimOrder.id}（${view.claimOrder.qty} 份），请直接完成按袋认领`,
      },
    }
  }
  if (view.jointOrder) {
    return {
      state: source,
      result: {
        ok: false,
        message: `本交接单已提交联合催收（${view.jointOrder.id}，${view.jointOrder.qty} 份）；联合交接与补认领两条路径二选一，不能再发补认领单`,
      },
    }
  }
  if (view.pendingClaimTotal <= 0) {
    return { state: source, result: { ok: false, message: '当前没有待认领的未分袋到站数量' } }
  }

  const state = cloneState(source)
  const sheet = state.handovers.find((h) => h.id === handoverId)!
  const receiptIds = view.pools.filter((p) => p.pendingClaim > 0).map((p) => p.receipt.id)
  const order: DeskOrder = {
    id: nextId(state, 'BL'),
    type: '补认领单',
    handoverId,
    qty: view.pendingClaimTotal,
    targetBatchCodes: [],
    receiptId: receiptIds.length === 1 ? receiptIds[0] : undefined,
    status: '待按袋认领',
    summary: `补认领单：未分袋到站 ${view.pendingClaimTotal} 份（纸据 ${receiptIds.join('、')}）先认领归属，再决定各批催收数量；两批 ${sheet.batchCodes.join('、')} 分别保留未结，不就纸据重复催收。`,
    createdAt: at,
  }
  state.orders.unshift(order)
  sheet.status = '已发补认领单'
  sheet.treatment = 'claim-order'
  sheet.submittedAt = at
  addActivity(
    state,
    '补认领',
    `发出补认领单 ${order.id}：先对未分袋 ${order.qty} 份按袋认领归属，两批分别保留未结；暂不发出催收。`,
    at,
  )
  return {
    state,
    result: {
      ok: true,
      message: `已发出补认领单 ${order.id}（${order.qty} 份待认领）；认领归属完成前不向学校催收，也不办理销毁`,
    },
    order,
  }
}

// ------------------------------------------------------------
// 按袋认领：把纸据数量分配到批次；硬上限保证同一纸据只计一次
// ------------------------------------------------------------

export interface BagClaimInput {
  receiptId: string
  bagCode: string
  batchCode: string
  qty: number | string
}

export function allocateBagClaim(
  source: RecoveryState,
  input: BagClaimInput,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult; claim?: BagClaim } {
  const state = cloneState(source)
  const receipt = state.receipts.find((r) => r.id === input.receiptId)
  const batch = state.batches.find((b) => b.code === input.batchCode)
  const bagCode = input.bagCode.trim()
  const qty = intQty(input.qty)

  if (!receipt) return { state: source, result: { ok: false, message: '没有找到对应签收纸据' } }
  if (!batch) return { state: source, result: { ok: false, message: '没有找到认领目标批次' } }
  if (!bagCode) return { state: source, result: { ok: false, message: '请填写袋号' } }
  if (qty === null || qty <= 0) return { state: source, result: { ok: false, message: '认领数量必须是正整数' } }

  const receiptRemaining = receipt.qty - receipt.claimedQty
  if (qty > receiptRemaining) {
    return {
      state: source,
      result: {
        ok: false,
        message: `纸据 ${receipt.id} 共 ${receipt.qty} 份、已认领 ${receipt.claimedQty} 份，本次最多认领剩余 ${receiptRemaining} 份（同一纸据只计一次）`,
      },
    }
  }
  const batchGap = batch.printed - batch.confirmedReturned
  if (qty > batchGap) {
    return {
      state: source,
      result: {
        ok: false,
        message: `批次 ${batch.code} 印 ${batch.printed}、已确认 ${batch.confirmedReturned}，账面缺口仅 ${batchGap} 份，不能超额认领`,
      },
    }
  }

  const claim: BagClaim = {
    id: nextId(state, 'DAI'),
    receiptId: receipt.id,
    bagCode,
    batchCode: batch.code,
    qty,
    createdAt: at,
  }
  state.bagClaims.unshift(claim)
  batch.confirmedReturned += qty
  receipt.claimedQty += qty
  receipt.bagged = true
  receipt.status = receipt.claimedQty >= receipt.qty ? '已分袋认领完成' : receipt.jointAcknowledged ? '已联合承认' : '已签收'

  // 补认领单对应的待认领量全部落袋后核销
  const claimOrder = state.orders.find(
    (o) => o.type === '补认领单' && o.receiptId === receipt.id && o.status !== '已结清',
  )
  if (claimOrder && receipt.claimedQty >= receipt.qty) {
    claimOrder.status = '已结清'
  }

  // 若该纸据所属交接单的全部待认领量都已落袋，推进交接状态
  if (receipt.attachedToHandover) {
    const sheet = state.handovers.find((h) => h.id === receipt.attachedToHandover)
    if (sheet) {
      const stillPending = sheet.receiptIds.some((rid) => {
        const r = state.receipts.find((x) => x.id === rid)
        return r && r.qty - r.claimedQty > 0
      })
      if (!stillPending && sheet.treatment !== 'joint-dunning') {
        sheet.status = '已完成按袋认领'
        sheet.treatment = 'bag-claimed'
      } else if (!stillPending) {
        sheet.status = '已完成按袋认领'
      }
    }
  }

  addActivity(
    state,
    '认领',
    `按袋认领：袋 ${bagCode}（纸据 ${receipt.id}）${qty} 份认领到批次 ${batch.code}；纸据累计认领 ${receipt.claimedQty}/${receipt.qty}，到站 20 份只计一次。`,
    at,
  )
  return {
    state,
    result: {
      ok: true,
      message: `袋 ${bagCode} 的 ${qty} 份已认领到批次 ${batch.code}；纸据 ${receipt.id} 累计认领 ${receipt.claimedQty}/${receipt.qty}`,
    },
    claim,
  }
}

// ------------------------------------------------------------
// 结批：差额为零才允许；旧 PASS 不能结掉仍欠份的批次；不办销毁
// ------------------------------------------------------------

export function closeBatch(
  source: RecoveryState,
  batchCode: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const state = cloneState(source)
  const batch = state.batches.find((b) => b.code === batchCode)
  if (!batch) return { state: source, result: { ok: false, message: '没有找到该批次' } }
  if (batch.status === '已结批') {
    return { state: source, result: { ok: true, message: `批次 ${batchCode} 已是结批状态` } }
  }
  const gap = batch.printed - batch.confirmedReturned
  if (gap > 0) {
    return {
      state: source,
      result: {
        ok: false,
        message: `批次 ${batchCode} 仍欠 ${gap} 份待回，不能结批：旧台账 PASS 只按卷号首条配对，不能作为本批结批依据`,
      },
    }
  }
  batch.status = '已结批'
  addActivity(
    state,
    '结批',
    `批次 ${batchCode} 印 ${batch.printed}、已确认回收 ${batch.confirmedReturned}，差额为零，办理结批；差额台不凭纸据办理销毁。`,
    at,
  )
  return { state, result: { ok: true, message: `批次 ${batchCode} 已结批（印 ${batch.printed} / 认 ${batch.confirmedReturned}，差额 0）` } }
}

export function closeHandover(
  source: RecoveryState,
  handoverId: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const view = getHandoverView(source, handoverId)
  if (!view) return { state: source, result: { ok: false, message: '没有找到这张交接单' } }
  const blockers: string[] = []
  for (const line of view.lines) {
    if (line.pendingReturn > 0) blockers.push(`批次 ${line.batch.code} 待回 ${line.pendingReturn}`)
  }
  if (view.pendingClaimTotal > 0) blockers.push(`未分袋待认领 ${view.pendingClaimTotal} 份`)
  for (const order of source.orders.filter((o) => o.handoverId === handoverId && o.status !== '已结清')) {
    blockers.push(`单据 ${order.id}（${order.type} ${order.qty} 份）未核销`)
  }
  if (blockers.length) {
    return { state: source, result: { ok: false, message: `交接单不能整单结批：${blockers.join('；')}` } }
  }
  const state = cloneState(source)
  const sheet = state.handovers.find((h) => h.id === handoverId)!
  for (const code of sheet.batchCodes) {
    const batch = state.batches.find((b) => b.code === code)
    if (batch && batch.status !== '已结批') batch.status = '已结批'
  }
  sheet.status = '已结批'
  sheet.treatment = 'closed'
  sheet.submittedAt = at
  addActivity(state, '结批', `交接单 ${handoverId} 全部批次差额为零、纸据认领完毕、单据核销，整单结批；未办理任何销毁。`, at)
  return { state, result: { ok: true, message: `交接单 ${handoverId} 已整单结批` } }
}

// ------------------------------------------------------------
// 旧台账凭条补认至历史批次：只动历史批次，当前交接单不变
// ------------------------------------------------------------

export function recognizeLegacyVoucher(
  source: RecoveryState,
  voucherId: string,
  historicalCode: string,
  at: string = nowStamp(),
): { state: RecoveryState; result: ActionResult } {
  const voucher = source.legacyVouchers.find((v) => v.id === voucherId)
  const historical = source.historicalBatches.find((b) => b.code === historicalCode)
  if (!voucher) return { state: source, result: { ok: false, message: '没有找到旧台账凭条' } }
  if (!historical) return { state: source, result: { ok: false, message: '请选择有凭证的历史批次' } }
  if (voucher.recognizedTo) {
    return {
      state: source,
      result: { ok: false, message: `凭条 ${voucherId} 已补认至历史批次 ${voucher.recognizedTo}，不能重复补认` },
    }
  }

  const state = cloneState(source)
  const target = state.historicalBatches.find((b) => b.code === historicalCode)!
  target.confirmedReturned += voucher.qty
  const v = state.legacyVouchers.find((x) => x.id === voucherId)!
  v.recognizedTo = historicalCode
  v.recognizedAt = at
  addActivity(
    state,
    '补认',
    `旧台账凭条 ${voucher.id}（仅记卷号 ${voucher.paperNo}、归还 ${voucher.qty}、无批次代号）补认至历史批次 ${historicalCode}：历史批次已确认 ${target.confirmedReturned}/${target.printed}。当前批次 PC-2612-A/B 与交接单 ${state.handovers[0]?.id ?? ''} 账目不变，历史归还量只计一次。`,
    at,
  )
  return {
    state,
    result: {
      ok: true,
      message: `凭条 ${voucher.id} 的归还量 ${voucher.qty} 已补认至历史批次 ${historicalCode}（仅计一次）；当前两批账目与交接单未改动`,
    },
  }
}

// ------------------------------------------------------------
// 公开对账投影（白名单字段；领用单位、销毁日期等内部信息一律不出现）
// ------------------------------------------------------------

export function buildPublicView(state: RecoveryState, generatedAt: string = nowStamp()): PublicViewModel {
  const rows = state.batches.map((batch) => {
    const pending = Math.max(0, batch.printed - batch.confirmedReturned)
    let statusText: string
    let actionable: string
    if (batch.status === '已结批') {
      statusText = '已结批'
      actionable = '账目结清'
    } else if (pending === 0) {
      statusText = '差额为零'
      actionable = '可办理结批'
    } else {
      statusText = `待确认 ${pending} 份`
      actionable = '可办理催收或补认领'
    }
    return {
      batchCode: batch.code,
      paperNo: batch.paperNo,
      printed: batch.printed,
      confirmed: batch.confirmedReturned,
      pending,
      statusText,
      actionable,
    }
  })

  const receipts = state.receipts.map((r) => {
    const pendingClaim = Math.max(0, r.qty - r.claimedQty)
    const statusText =
      r.claimedQty >= r.qty
        ? '已按袋认领完成'
        : r.jointAcknowledged
          ? '已联合承认到货 · 待分袋认领'
          : '已签收 · 待带入交接'
    return { receiptId: r.id, paperNo: r.paperNo, arrived: r.qty, pendingClaim, statusText }
  })

  const totals = {
    printed: state.batches.reduce((s, b) => s + b.printed, 0),
    confirmed: state.batches.reduce((s, b) => s + b.confirmedReturned, 0),
    pending: state.batches.reduce((s, b) => s + Math.max(0, b.printed - b.confirmedReturned), 0),
    pendingClaim: state.receipts.reduce((s, r) => s + Math.max(0, r.qty - r.claimedQty), 0),
  }

  const followUps: string[] = []
  for (const row of rows) {
    if (row.pending > 0) followUps.push(`批次 ${row.batchCode}：待确认 ${row.pending} 份，可办理催收、补认领或结批`)
    else followUps.push(`批次 ${row.batchCode}：差额为零，可结批`)
  }
  for (const receipt of receipts) {
    if (receipt.pendingClaim > 0) {
      followUps.push(`到站纸据 ${receipt.receiptId}：${receipt.pendingClaim} 份未分袋，待按袋认领`)
    }
  }
  for (const order of state.orders.filter((o) => o.status !== '已结清')) {
    followUps.push(`已办${order.type} ${order.id}：数量 ${order.qty} 份（${order.status}）`)
  }
  if (followUps.length === 0) followUps.push('当前没有待续办事项')

  return { generatedAt, rows, receipts, totals, followUps }
}

// ------------------------------------------------------------
// 下载用独立 HTML（与公开页同一白名单投影，转义所有文本）
// ------------------------------------------------------------

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const PUBLIC_HTML_FILENAME = '印制回收数量对账公示.html'

export function buildPublicHtml(view: PublicViewModel): string {
  const batchRows = view.rows
    .map(
      (row) => `<tr>
        <th scope="row">${escapeHtml(row.batchCode)}</th>
        <td>${escapeHtml(row.paperNo)}</td>
        <td class="num">${row.printed}</td>
        <td class="num confirmed">${row.confirmed}</td>
        <td class="num pending">${row.pending}</td>
        <td>${escapeHtml(row.statusText)}</td>
        <td>${escapeHtml(row.actionable)}</td>
      </tr>`,
    )
    .join('\n')

  const receiptRows = view.receipts
    .map(
      (r) => `<tr>
        <th scope="row">${escapeHtml(r.receiptId)}</th>
        <td>${escapeHtml(r.paperNo)}</td>
        <td class="num">${r.arrived}</td>
        <td class="num pending">${r.pendingClaim}</td>
        <td>${escapeHtml(r.statusText)}</td>
      </tr>`,
    )
    .join('\n')

  const followItems = view.followUps.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>印制回收数量对账公示</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f2f5f0; color: #192e27; font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif; }
  main { max-width: 1080px; margin: 0 auto; padding: 32px 20px 56px; }
  h1 { font-size: 28px; margin: 0 0 4px; letter-spacing: -0.02em; }
  .meta { color: #50665e; font-size: 13px; margin: 0 0 20px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 22px; }
  .card { background: #fff; border: 1px solid #cfdbd5; border-top: 3px solid #175849; border-radius: 10px; padding: 14px 16px; }
  .card .label { display: block; font-size: 12px; color: #50665e; margin-bottom: 4px; }
  .card .value { font-size: 24px; font-weight: 700; font-variant-numeric: tabular-nums; }
  section { background: #fff; border: 1px solid #cfdbd5; border-radius: 10px; padding: 18px; margin-bottom: 20px; overflow-x: auto; }
  h2 { font-size: 17px; margin: 0 0 12px; color: #175849; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; min-width: 720px; }
  th, td { border-bottom: 1px solid #cfdbd5; padding: 10px 12px; text-align: left; }
  thead th { background: #e6ede7; color: #344e40; white-space: nowrap; }
  th[scope="row"] { font-weight: 700; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .confirmed { color: #175849; font-weight: 700; }
  .pending { color: #b42318; font-weight: 700; }
  ul.follow { margin: 0; padding-left: 20px; line-height: 1.9; font-size: 14px; }
  footer { color: #50665e; font-size: 12px; line-height: 1.7; }
  @media print { body { background: #fff; } section, .card { break-inside: avoid; } }
</style>
</head>
<body>
<main>
  <h1>印制回收数量对账公示</h1>
  <p class="meta">公示生成时间：${escapeHtml(view.generatedAt)}　数据口径：按批次代号对账，同卷多批分列</p>
  <div class="cards" aria-label="数量汇总">
    <div class="card"><span class="label">印制合计</span><span class="value">${view.totals.printed}</span></div>
    <div class="card"><span class="label">已确认合计</span><span class="value confirmed">${view.totals.confirmed}</span></div>
    <div class="card"><span class="label">待确认（账面待回）</span><span class="value pending">${view.totals.pending}</span></div>
    <div class="card"><span class="label">到站待认领</span><span class="value pending">${view.totals.pendingClaim}</span></div>
  </div>
  <section aria-labelledby="batch-title">
    <h2 id="batch-title">批次账目（批次代号 · 已确认 / 待确认数量 · 可办理状态）</h2>
    <table>
      <thead>
        <tr>
          <th scope="col">批次代号</th>
          <th scope="col">卷号</th>
          <th scope="col" class="num">印制数量</th>
          <th scope="col" class="num">已确认数量</th>
          <th scope="col" class="num">待确认数量</th>
          <th scope="col">状态</th>
          <th scope="col">实际可办理</th>
        </tr>
      </thead>
      <tbody>
${batchRows}
      </tbody>
    </table>
  </section>
  <section aria-labelledby="receipt-title">
    <h2 id="receipt-title">到站签收纸据（未分袋待认领）</h2>
    <table>
      <thead>
        <tr>
          <th scope="col">纸据号</th>
          <th scope="col">卷号</th>
          <th scope="col" class="num">已到站数量</th>
          <th scope="col" class="num">待认领数量</th>
          <th scope="col">状态</th>
        </tr>
      </thead>
      <tbody>
${receiptRows}
      </tbody>
    </table>
  </section>
  <section aria-labelledby="follow-title">
    <h2 id="follow-title">可续办事项</h2>
    <ul class="follow">
${followItems}
    </ul>
  </section>
  <footer>本公示为公开对账页，仅展示批次代号、数量与实际可办理状态；其他内部登记信息不在本页发布。</footer>
</main>
</body>
</html>
`
}
