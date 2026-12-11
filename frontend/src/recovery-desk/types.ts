/**
 * 试卷回收差额台 —— 印制回收差额交接视图的领域类型。
 *
 * 口径约定（与任务剧本一致）：
 * - 批次账目按「批次代号」建账；旧台账只记卷号、没有批次代号，不能按卷号把归还量混进当前批次。
 * - 签收纸据只证明「数量已到站」；未分袋时不能分到任一批，进入「待认领」。
 * - 已到站纸据在联合交接中只抵减/登记一次，不得再按未回重复催收，也不得凭纸据办理销毁。
 */

export type BatchStatus = '交接中' | '已平账' | '已结批'

export interface BatchAccount {
  /** 批次代号（公开页可见，是对账的主键） */
  code: string
  /** 卷号（同卷多批共用） */
  paperNo: string
  /** 领用单位 / 学校 —— 仅限内部，公开页与下载 HTML 一律不输出 */
  unit: string
  /** 校内别名，如 北校 / 东校 —— 仅限内部 */
  alias: string
  /** 印制数量 */
  printed: number
  /** 批次账目已确认回收数量（直接回收 + 已按袋认领分配到本批的到站量） */
  confirmedReturned: number
  status: BatchStatus
  note: string
  createdAt: string
}

export type ReceiptStatus = '已签收' | '已联合承认' | '已分袋认领完成'

/** 签收纸据（到站实物凭证） */
export interface PaperReceipt {
  id: string
  paperNo: string
  /** 接收站 —— 内部信息 */
  station: string
  qty: number
  /** 是否已分袋；剧本中的关键纸据为 false（未分袋 20 份） */
  bagged: boolean
  signedBy: string
  signedAt: string
  note: string
  /** 被带入哪张交接单 */
  attachedToHandover: string | null
  /** 接收站是否按联合交接承认到货 */
  jointAcknowledged: boolean
  /** 已通过按袋认领分配出去的数量（同一纸据只计一次） */
  claimedQty: number
  status: ReceiptStatus
}

/** 按袋认领记录：把未分袋到站量分配到具体批次 */
export interface BagClaim {
  id: string
  receiptId: string
  bagCode: string
  batchCode: string
  qty: number
  createdAt: string
}

/** 旧台账凭条：只记卷号、没有批次代号的已结凭条 */
export interface LegacyVoucher {
  id: string
  paperNo: string
  /** 凭条上的归还量 */
  qty: number
  closed: boolean
  /** 始终为空 —— 没有批次代号 */
  batchCode: ''
  issuedAt: string
  note: string
  /** 补认目标历史批次代号 */
  recognizedTo: string | null
  recognizedAt: string | null
}

/** 有凭证的历史批次（旧凭条只能补认到这里） */
export interface HistoricalBatch {
  code: string
  paperNo: string
  unit: string
  printed: number
  confirmedReturned: number
  credential: string
  note: string
}

export type DeskOrderType = '联合催收' | '补认领单' | '催收单'
export type DeskOrderStatus = '已发出' | '待按袋认领' | '认领核销中' | '已结清'

/** 交接单办理产生的单据：催收单 / 补认领单 */
export interface DeskOrder {
  id: string
  type: DeskOrderType
  handoverId: string
  /** 单据数量（催收为发出份数；补认领为待认领份数） */
  qty: number
  /** 涉及的当前批次代号 */
  targetBatchCodes: string[]
  /** 关联的到站纸据 */
  receiptId?: string
  status: DeskOrderStatus
  summary: string
  createdAt: string
}

export type HandoverStatus =
  | '待处理'
  | '已提交联合催收'
  | '已发补认领单'
  | '已完成按袋认领'
  | '已结批'

export type HandoverTreatment = 'none' | 'joint-dunning' | 'claim-order' | 'bag-claimed' | 'closed'

/** 印制回收差额交接单 */
export interface HandoverSheet {
  id: string
  title: string
  shift: string
  createdAt: string
  /** 本单覆盖的当前批次代号 */
  batchCodes: string[]
  /** 已带入本单的签收纸据 id */
  receiptIds: string[]
  status: HandoverStatus
  treatment: HandoverTreatment
  submittedAt: string | null
}

export interface ActivityEvent {
  id: string
  at: string
  kind: '登记' | '纸据' | '交接' | '催收' | '补认领' | '认领' | '结批' | '补认' | '重置'
  message: string
}

export interface RecoveryState {
  version: number
  batches: BatchAccount[]
  receipts: PaperReceipt[]
  bagClaims: BagClaim[]
  legacyVouchers: LegacyVoucher[]
  historicalBatches: HistoricalBatch[]
  handovers: HandoverSheet[]
  orders: DeskOrder[]
  activities: ActivityEvent[]
  seq: number
}

export interface ActionResult {
  ok: boolean
  message: string
}

/** 交接单中单个批次的分列数量视图 */
export interface BatchHandoverLine {
  batch: BatchAccount
  /** 待回 = 印制 − 批次已确认回收（账面缺口） */
  pendingReturn: number
  /** 已到站（本纸据按袋认领进本批的数量，累计） */
  arrivedClaimed: number
  /** 本批是否仍有账面缺口 */
  open: boolean
  /** 实际可办理状态文案（内部视图） */
  actionable: string
}

/** 交接单中一张纸据的待认领池视图 */
export interface ReceiptPoolLine {
  receipt: PaperReceipt
  /** 已到站数量（纸据数量） */
  arrived: number
  /** 待认领 = 纸据数量 − 已按袋认领数量 */
  pendingClaim: number
}

export interface HandoverView {
  sheet: HandoverSheet
  lines: BatchHandoverLine[]
  pools: ReceiptPoolLine[]
  bookGapTotal: number
  arrivedTotal: number
  claimedTotal: number
  pendingClaimTotal: number
  /** 按联合口径计算的净催收量：账面缺口合计 − 未分袋到站待认领合计（只抵减一次） */
  jointDunningQty: number
  openItems: string[]
  jointOrder: DeskOrder | null
  claimOrder: DeskOrder | null
}

/** 公开对账行：只含可公开字段 */
export interface PublicReconciliationRow {
  batchCode: string
  paperNo: string
  printed: number
  confirmed: number
  pending: number
  statusText: string
  actionable: string
}

export interface PublicReceiptRow {
  receiptId: string
  paperNo: string
  arrived: number
  pendingClaim: number
  statusText: string
}

export interface PublicViewModel {
  generatedAt: string
  rows: PublicReconciliationRow[]
  receipts: PublicReceiptRow[]
  totals: { printed: number; confirmed: number; pending: number; pendingClaim: number }
  followUps: string[]
}
