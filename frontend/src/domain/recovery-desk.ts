/**
 * 试卷回收差额台领域逻辑的常规入口（与 src/domain/<模块>.ts 约定对齐）。
 * 完整实现位于 @/recovery-desk/domain，视图与持久化分别在
 * @/views/RecoveryDesk.vue、@/views/PublicReconciliation.vue、@/recovery-desk/store.ts。
 */
export * from '@/recovery-desk/domain'
export type {
  ActionResult,
  BagClaim,
  BatchAccount,
  BatchHandoverLine,
  DeskOrder,
  DeskOrderStatus,
  HandoverSheet,
  HandoverStatus,
  HandoverTreatment,
  HandoverView,
  LegacyVoucher,
  HistoricalBatch,
  PaperReceipt,
  PublicReconciliationRow,
  PublicReceiptRow,
  PublicViewModel,
  ReceiptPoolLine,
  RecoveryState,
  ActivityEvent,
} from '@/recovery-desk/types'
export { SEED_RECOVERY_STATE, buildSeedState, SCENARIO_DATE } from '@/recovery-desk/seed'
