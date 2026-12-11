import type { RecoveryState } from './types'

// 虚构剧本数据：学校、批次、纸据、凭条全部为虚构，仅用于走完交接。
//
// 口径故事（与任务描述一一对应）：
// - 同卷 SJ-2026-12 有两个当前批次：北校批 PC-2612-A 印 40、批次账目已确认 20（缺口 20）；
//   东校批 PC-2612-B 印 30、已确认 10（缺口 20）。两批账面缺口合计 40。
// - 城北回收接收站收到同一批未分袋的 20 份（纸据 PZ-261211-01，已签），只证明 20 份到站，
//   尚无实物可分到任一批 => 待认领 20。
// - 旧台账（src/data/seed.ts 的 print/recall）只按卷号记账：北校卷号行 40/40、东校 30/10，
//   旧「印制回收闭环」规则按卷号首条配对，仍显示 PASS，掩盖两个批次各 20 的缺口。
// - 旧台账另有只记卷号 SJ-2025-Q4、没有批次代号的已结凭条 JT-20251108-07（归还 20），
//   只能补认到有凭证的历史批次 PC-2025-Q4-H，绝不能计入当前两批。

export const SCENARIO_DATE = '2026-12-11'

export function buildSeedState(now: string = SCENARIO_DATE + 'T20:30:00'): RecoveryState {
  return {
    version: 1,
    seq: 100,
    batches: [
      {
        code: 'PC-2612-A',
        paperNo: 'SJ-2026-12',
        unit: '北辰中学',
        alias: '北校',
        printed: 40,
        confirmedReturned: 20,
        status: '交接中',
        note: '北校同卷批次：已袋回确认 20；账面缺口 20 与城北站未分袋纸据 PZ-261211-01 同量，纸据尚未分到本批。',
        createdAt: '2026-12-08 09:00',
      },
      {
        code: 'PC-2612-B',
        paperNo: 'SJ-2026-12',
        unit: '东澜中学',
        alias: '东校',
        printed: 30,
        confirmedReturned: 10,
        status: '交接中',
        note: '东校同卷批次：印 30 回 10，账面缺口 20；旧台账按卷号混记时被北校 40/40 的 PASS 掩盖。',
        createdAt: '2026-12-08 10:30',
      },
    ],
    receipts: [
      {
        id: 'PZ-261211-01',
        paperNo: 'SJ-2026-12',
        station: '城北回收接收站',
        qty: 20,
        bagged: false,
        signedBy: '接收站值班员 岑岭',
        signedAt: '2026-12-11 09:20',
        note: '同一接收站收到未分袋的 20 份，两批同卷各有账面缺口；这张已签纸据只证明 20 份已到站，尚无实物可分到任一批。',
        attachedToHandover: null,
        jointAcknowledged: false,
        claimedQty: 0,
        status: '已签收',
      },
    ],
    bagClaims: [],
    legacyVouchers: [
      {
        id: 'JT-20251108-07',
        paperNo: 'SJ-2025-Q4',
        qty: 20,
        closed: true,
        batchCode: '',
        issuedAt: '2025-11-08',
        note: '旧台账已结凭条：只记卷号、没有批次代号。登记人员从差额台打开凭条，将归还量补认至有凭证的历史批次。',
        recognizedTo: null,
        recognizedAt: null,
      },
    ],
    historicalBatches: [
      {
        code: 'PC-2025-Q4-H',
        paperNo: 'SJ-2025-Q4',
        unit: '清和中学',
        printed: 120,
        confirmedReturned: 100,
        credential: '印制凭证 YZ-2025-Q4-12、分袋签收条 6 张、回收交接回执 HZ-2025-Q4-03 齐全',
        note: '2025 年秋季历史批次，凭证完整、可接收旧卷号凭条补认。',
      },
    ],
    handovers: [
      {
        id: 'HD-261211-02',
        title: '2026-12-11 下一班印制回收差额交接单',
        shift: '下一班 · 夜班',
        createdAt: '2026-12-11 20:00',
        batchCodes: ['PC-2612-A', 'PC-2612-B'],
        receiptIds: [],
        status: '待处理',
        treatment: 'none',
        submittedAt: null,
      },
    ],
    orders: [],
    activities: [
      {
        id: 'EV-1',
        at: '2026-12-11 20:05',
        kind: '交接',
        message: '上一班移交：北校批 PC-2612-A（印40认20）、东校批 PC-2612-B（印30认10）同卷差额待核。',
      },
      {
        id: 'EV-2',
        at: '2026-12-11 09:20',
        kind: '纸据',
        message: '城北回收接收站签收未分袋纸据 PZ-261211-01：SJ-2026-12 共 20 份，待带入下一班交接单。',
      },
      {
        id: 'EV-3',
        at: '2025-11-08 16:00',
        kind: '登记',
        message: '旧台账登记已结凭条 JT-20251108-07：仅记卷号 SJ-2025-Q4、归还 20，无批次代号。',
      },
    ],
  }
}

export const SEED_RECOVERY_STATE: RecoveryState = buildSeedState()
