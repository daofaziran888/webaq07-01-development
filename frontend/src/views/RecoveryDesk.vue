<template>
  <section class="rd-page page" data-testid="recovery-desk-page">
    <header class="page-head">
      <div>
        <h2>试卷回收差额台</h2>
        <p class="page-desc">
          下一班核对到站实物与批次账目后，从交接单办理催收、补认领或结批。批次按代号建账；签收纸据只证明到站，未分袋不归属任一批。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/public-recovery" data-testid="goto-public">数量对账公示</RouterLink>
        <button class="btn" type="button" data-testid="register-receipt" @click="openReceiptModal">登记签收纸据</button>
        <button class="btn primary" type="button" data-testid="register-batch" @click="openBatchModal">登记印制与回收</button>
        <button class="btn ghost" type="button" data-testid="reset-scenario" @click="onReset">重置剧本</button>
      </div>
    </header>

    <!-- 旧闭环仍 PASS 的问题提示 -->
    <aside class="pass-banner" data-testid="old-pass-banner" aria-label="旧印制回收闭环判定说明">
      <span class="pass-badge">PASS</span>
      <div>
        <strong>旧「印制回收闭环」一栏仍显示 PASS：</strong>
        通用合规规则按卷号配对印/回且只取首条，同卷多批次时会用北校 40/40 掩盖东校批 30/10 的 20 份缺口。
        本差额台改按<b>批次代号</b>重算，PASS 不能作为结掉欠份批次的依据。
        <RouterLink to="/print" class="banner-link" data-testid="goto-print-module">前往印制登记查看旧合规栏</RouterLink>
      </div>
    </aside>

    <div class="stat-row" aria-label="差额台汇总">
      <article class="stat-card">
        <span class="stat-label">当前批次</span>
        <strong class="stat-value" data-testid="rd-batch-count">{{ stats.batchCount }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">当前待回总量</span>
        <strong class="stat-value pending" data-testid="rd-total-pending-return">{{ stats.pendingReturn }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已到站纸据数量</span>
        <strong class="stat-value" data-testid="rd-arrived-total">{{ stats.arrived }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">到站待认领</span>
        <strong class="stat-value pending" data-testid="rd-pending-claim">{{ stats.pendingClaim }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">联合催收已发合计</span>
        <strong class="stat-value warn" data-testid="rd-dunning-total">{{ stats.dunningQty }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">补认领单合计</span>
        <strong class="stat-value warn" data-testid="rd-claim-order-total">{{ stats.claimQty }}</strong>
      </article>
    </div>

    <p v-if="notice" class="desk-feedback" :class="notice.ok ? 'ok' : 'error'" role="status" data-testid="desk-feedback">
      {{ notice.text }}
    </p>

    <!-- 交接单选择 / 打开 -->
    <section class="rd-card" aria-labelledby="handover-list-title">
      <h3 id="handover-list-title" class="rd-section-title">交接单</h3>
      <div class="handover-list">
        <article
          v-for="sheet in state.handovers"
          :key="sheet.id"
          class="handover-chip"
          :class="{ active: sheet.id === activeHandoverId }"
          :data-testid="`handover-card-${sheet.id}`"
        >
          <div class="handover-chip-main">
            <strong>{{ sheet.title }}</strong>
            <span class="handover-chip-meta">{{ sheet.id }} · {{ sheet.shift }} · 建单 {{ sheet.createdAt }}</span>
          </div>
          <span class="status-pill" :class="handoverStatusClass(sheet.status)" data-testid="handover-status">{{ sheet.status }}</span>
          <button
            class="btn primary"
            type="button"
            :data-testid="`open-handover-${sheet.id}`"
            @click="openHandover(sheet.id)"
          >打开交接单</button>
        </article>
        <p v-if="!state.handovers.length" class="empty-state">暂无交接单，可先登记批次与纸据。</p>
      </div>
    </section>

    <!-- 印制回收差额交接视图（核心） -->
    <section v-if="view" class="rd-card handover-sheet" data-testid="handover-sheet" aria-labelledby="sheet-title">
      <header class="sheet-head">
        <div>
          <h3 id="sheet-title">印制回收差额交接视图 · {{ view.sheet.id }}</h3>
          <p class="sheet-sub">{{ view.sheet.title }}；核对到站实物与批次账目后办理催收、补认领或结批。</p>
        </div>
        <span class="status-pill" :class="handoverStatusClass(view.sheet.status)" data-testid="sheet-status">{{ view.sheet.status }}</span>
      </header>

      <div class="sheet-totals" data-testid="sheet-totals" aria-label="交接单数量汇总">
        <div class="sheet-total"><span>账面待回合计</span><strong class="pending" data-testid="sheet-book-gap">{{ view.bookGapTotal }}</strong></div>
        <div class="sheet-total"><span>已到站合计</span><strong data-testid="sheet-arrived">{{ view.arrivedTotal }}</strong></div>
        <div class="sheet-total"><span>其中待认领</span><strong class="pending" data-testid="sheet-pending-claim">{{ view.pendingClaimTotal }}</strong></div>
        <div class="sheet-total formula"><span>联合口径净催收（缺口−待认领，只抵一次）</span><strong class="warn" data-testid="sheet-joint-qty">{{ view.jointDunningQty }}</strong></div>
      </div>

      <div class="table-scroll">
        <table class="data-table sheet-table" data-testid="handover-quantity-table">
          <thead>
            <tr>
              <th scope="col">批次代号 / 纸据号</th>
              <th scope="col">卷号</th>
              <th scope="col">领用单位 / 接收站（内部）</th>
              <th scope="col" class="num">印制</th>
              <th scope="col" class="num">已确认回收</th>
              <th scope="col" class="num" data-testid="col-arrived">已到站</th>
              <th scope="col" class="num" data-testid="col-pending-return">待回</th>
              <th scope="col" class="num" data-testid="col-pending-claim">待认领</th>
              <th scope="col">状态 / 可办理</th>
              <th scope="col">办理</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="line in view.lines"
              :key="line.batch.code"
              class="batch-line"
              :data-testid="`sheet-row-${line.batch.code}`"
            >
              <th scope="row" class="batch-code">{{ line.batch.code }}<span class="alias-tag">{{ line.batch.alias }}</span></th>
              <td>{{ line.batch.paperNo }}</td>
              <td class="internal-cell">{{ line.batch.unit }}</td>
              <td class="num">{{ line.batch.printed }}</td>
              <td class="num">{{ line.batch.confirmedReturned }}</td>
              <td class="num" data-testid="line-arrived">{{ line.arrivedClaimed }}</td>
              <td class="num pending" data-testid="line-pending-return">{{ line.pendingReturn }}</td>
              <td class="num muted-num">0</td>
              <td>{{ line.actionable }}</td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`sheet-close-batch-${line.batch.code}`"
                  :disabled="line.pendingReturn > 0 || line.batch.status === '已结批'"
                  :title="line.pendingReturn > 0 ? `仍欠 ${line.pendingReturn} 份，不能结批` : '差额为零，可结批'"
                  @click="onCloseBatch(line.batch.code)"
                >结批</button>
              </td>
            </tr>
            <tr
              v-for="pool in view.pools"
              :key="pool.receipt.id"
              class="pool-line"
              :data-testid="`sheet-pool-${pool.receipt.id}`"
            >
              <th scope="row" class="batch-code">{{ pool.receipt.id }}<span class="pool-tag">未分袋纸据</span></th>
              <td>{{ pool.receipt.paperNo }}</td>
              <td class="internal-cell">{{ pool.receipt.station }} · {{ pool.receipt.signedBy }}</td>
              <td class="num muted-num">—</td>
              <td class="num muted-num">—</td>
              <td class="num" data-testid="pool-arrived">{{ pool.arrived }}</td>
              <td class="num muted-num">—</td>
              <td class="num pending" data-testid="pool-pending-claim">{{ pool.pendingClaim }}</td>
              <td>{{ pool.receipt.status }}；纸据只证明到站，不可凭以销毁</td>
              <td class="row-actions">
                <button class="link" type="button" data-testid="open-bag-claim-from-pool" @click="openBagModal(pool.receipt.id)">按袋认领</button>
              </td>
            </tr>
            <tr v-if="!view.lines.length && !view.pools.length">
              <td colspan="10" class="empty-state">交接单尚未覆盖批次或纸据</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="open-items" data-testid="handover-open-items" aria-live="polite">
        <h4>续办事项</h4>
        <ul v-if="view.openItems.length" role="list">
          <li v-for="(item, i) in view.openItems" :key="i">{{ item }}</li>
        </ul>
        <p v-else class="no-items" data-testid="handover-no-items">交接单没有续办事项</p>
      </div>

      <div class="sheet-actions">
        <div class="attach-box">
          <label class="attach-label" for="attach-receipt-select">带入签收纸据</label>
          <select id="attach-receipt-select" v-model="attachReceiptId" data-testid="attach-receipt-select">
            <option value="">选择未带入的纸据…</option>
            <option
              v-for="r in unattachedReceipts"
              :key="r.id"
              :value="r.id"
            >{{ r.id }} · {{ r.qty }} 份 · {{ r.paperNo }}（{{ r.bagged ? '已分袋' : '未分袋' }}）</option>
          </select>
          <button class="btn" type="button" data-testid="attach-receipt-btn" :disabled="!attachReceiptId" @click="onAttach">带入所选纸据</button>
        </div>
        <button
          class="btn primary"
          type="button"
          data-testid="submit-joint-dunning"
          :disabled="Boolean(view.jointOrder) || Boolean(view.claimOrder)"
          :title="view.jointOrder ? `已发出 ${view.jointOrder.id}，不得重复催收` : view.claimOrder ? `已选择补认领路径（${view.claimOrder.id}），请先按袋认领` : '接收站按联合交接承认到货，只发一笔净催收'"
          @click="onJointDunning"
        >按联合交接承认到货 · 提交联合催收</button>
        <button
          class="btn"
          type="button"
          data-testid="create-claim-order"
          :disabled="Boolean(view.claimOrder) || view.pendingClaimTotal === 0 || Boolean(view.jointOrder)"
          :title="view.jointOrder ? `已提交联合催收（${view.jointOrder.id}），两条交接路径二选一` : '两批分别保留未结，先发补认领单认归属'"
          @click="onClaimOrder"
        >发出补认领单（先认 20 份归属）</button>
        <button class="btn" type="button" data-testid="open-bag-claim" @click="openBagModal()">按袋认领</button>
        <button class="btn ghost" type="button" data-testid="close-handover" @click="onCloseHandover">整单结批</button>
      </div>

      <!-- 本交接单产生的单据 -->
      <div class="order-list" data-testid="order-list">
        <h4>交接单据（催收 / 补认领）</h4>
        <p v-if="!sheetOrders.length" class="empty-state" data-testid="order-empty">
          尚未提交催收或补认领；提交后这里逐笔列示，同一纸据不会重复催收。
        </p>
        <article
          v-for="order in sheetOrders"
          :key="order.id"
          class="order-card"
          :class="order.type === '联合催收' ? 'dunning' : 'claim'"
          :data-testid="`order-card-${order.id}`"
          :data-order-type="order.type"
        >
          <div class="order-head">
            <span class="order-type-badge" :class="order.type === '联合催收' ? 'dunning' : 'claim'">{{ order.type }}</span>
            <strong class="order-id">{{ order.id }}</strong>
            <span class="order-qty" data-testid="order-qty">数量 {{ order.qty }} 份</span>
            <span class="status-pill" :class="orderStatusClass(order.status)">{{ order.status }}</span>
          </div>
          <p class="order-summary">{{ order.summary }}</p>
          <p class="order-meta">
            关联批次：{{ order.targetBatchCodes.length ? order.targetBatchCodes.join('、') : '归属待按袋认领' }}
            <template v-if="order.receiptId"> · 关联纸据：{{ order.receiptId }}</template>
            · 提交时间：{{ order.createdAt }}
          </p>
        </article>
      </div>
    </section>

    <!-- 批次账目（内部，含领用单位） -->
    <section class="rd-card" aria-labelledby="batch-table-title">
      <header class="rd-card-head">
        <h3 id="batch-table-title" class="rd-section-title">批次账目（内部）</h3>
        <span class="rd-hint">领用单位仅内部可见；公开对账页与下载 HTML 不含本列</span>
      </header>
      <div class="table-scroll">
        <table class="data-table" data-testid="batch-table">
          <thead>
            <tr>
              <th scope="col">批次代号</th>
              <th scope="col">卷号</th>
              <th scope="col">领用单位</th>
              <th scope="col">校内别名</th>
              <th scope="col" class="num">印制</th>
              <th scope="col" class="num">已确认回收</th>
              <th scope="col" class="num">待回</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in state.batches" :key="b.code" :data-testid="`batch-row-${b.code}`">
              <th scope="row" class="batch-code">{{ b.code }}</th>
              <td>{{ b.paperNo }}</td>
              <td>{{ b.unit }}</td>
              <td>{{ b.alias || '—' }}</td>
              <td class="num">{{ b.printed }}</td>
              <td class="num">{{ b.confirmedReturned }}</td>
              <td class="num pending">{{ Math.max(0, b.printed - b.confirmedReturned) }}</td>
              <td>{{ b.status }}</td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`ledger-close-batch-${b.code}`"
                  :disabled="b.printed - b.confirmedReturned > 0 || b.status === '已结批'"
                  @click="onCloseBatch(b.code)"
                >结批</button>
              </td>
            </tr>
            <tr v-if="!state.batches.length"><td colspan="9" class="empty-state">暂无批次，点击「登记印制与回收」建账</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 签收纸据（内部） -->
    <section class="rd-card" aria-labelledby="receipt-table-title">
      <header class="rd-card-head">
        <h3 id="receipt-table-title" class="rd-section-title">签收纸据（到站实物凭证）</h3>
        <span class="rd-hint">已签纸据只证明数量到站；未分袋需按袋认领，不能凭纸据销毁</span>
      </header>
      <div class="table-scroll">
        <table class="data-table" data-testid="receipt-table">
          <thead>
            <tr>
              <th scope="col">纸据号</th>
              <th scope="col">卷号</th>
              <th scope="col">接收站</th>
              <th scope="col" class="num">数量</th>
              <th scope="col">分袋</th>
              <th scope="col">签收人 / 时间</th>
              <th scope="col" class="num">已认领</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in state.receipts" :key="r.id" :data-testid="`receipt-row-${r.id}`">
              <th scope="row" class="batch-code">{{ r.id }}</th>
              <td>{{ r.paperNo }}</td>
              <td>{{ r.station }}</td>
              <td class="num">{{ r.qty }}</td>
              <td>{{ r.bagged ? '已分袋' : '未分袋' }}</td>
              <td>{{ r.signedBy }}<br /><span class="muted">{{ r.signedAt }}</span></td>
              <td class="num">{{ r.claimedQty }}/{{ r.qty }}</td>
              <td>{{ r.status }}</td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`bring-receipt-${r.id}`"
                  :disabled="r.attachedToHandover === activeHandoverId"
                  @click="onAttachReceiptRow(r.id)"
                >{{ r.attachedToHandover === activeHandoverId ? '已在交接单' : '带入交接单' }}</button>
                <button class="link" type="button" :data-testid="`claim-receipt-${r.id}`" @click="openBagModal(r.id)">按袋认领</button>
              </td>
            </tr>
            <tr v-if="!state.receipts.length"><td colspan="9" class="empty-state">暂无签收纸据</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 旧台账凭条补认 -->
    <section class="rd-card legacy-card" aria-labelledby="legacy-title">
      <header class="rd-card-head">
        <h3 id="legacy-title" class="rd-section-title">旧台账凭条补认（只记卷号、没有批次代号）</h3>
        <span class="rd-hint">补认只能进入有凭证的历史批次；历史补认不改动当前交接单</span>
      </header>
      <div class="table-scroll">
        <table class="data-table" data-testid="legacy-voucher-table">
          <thead>
            <tr>
              <th scope="col">凭条号</th>
              <th scope="col">卷号</th>
              <th scope="col">批次代号</th>
              <th scope="col" class="num">归还量</th>
              <th scope="col">出具日期</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in state.legacyVouchers" :key="v.id" :data-testid="`legacy-row-${v.id}`">
              <th scope="row" class="batch-code">{{ v.id }}</th>
              <td>{{ v.paperNo }}</td>
              <td><span class="no-batch-tag">无批次代号</span></td>
              <td class="num">{{ v.qty }}</td>
              <td>{{ v.issuedAt }}</td>
              <td>
                <span v-if="v.recognizedTo" class="status-pill ok" data-testid="legacy-recognized">
                  已补认至 {{ v.recognizedTo }}
                </span>
                <span v-else class="status-pill warn">已结凭条 · 待补认</span>
              </td>
              <td class="row-actions">
                <button
                  class="link"
                  type="button"
                  :data-testid="`recognize-legacy-${v.id}`"
                  :disabled="Boolean(v.recognizedTo)"
                  @click="openLegacyModal(v.id)"
                >补认至历史批次</button>
              </td>
            </tr>
            <tr v-if="!state.legacyVouchers.length"><td colspan="7" class="empty-state">暂无旧台账凭条</td></tr>
          </tbody>
        </table>
      </div>

      <h4 class="sub-title">有凭证的历史批次</h4>
      <div class="table-scroll">
        <table class="data-table" data-testid="historical-batch-table">
          <thead>
            <tr>
              <th scope="col">历史批次代号</th>
              <th scope="col">卷号</th>
              <th scope="col">领用单位</th>
              <th scope="col" class="num">印制</th>
              <th scope="col" class="num">已确认归还</th>
              <th scope="col">凭证</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="h in state.historicalBatches" :key="h.code" :data-testid="`historical-row-${h.code}`">
              <th scope="row" class="batch-code">{{ h.code }}</th>
              <td>{{ h.paperNo }}</td>
              <td>{{ h.unit }}</td>
              <td class="num">{{ h.printed }}</td>
              <td class="num" data-testid="historical-confirmed">{{ h.confirmedReturned }}</td>
              <td>{{ h.credential }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 交接轨迹 -->
    <section class="rd-card" aria-labelledby="activity-title">
      <h3 id="activity-title" class="rd-section-title">交接轨迹</h3>
      <ol class="activity-log" data-testid="activity-log">
        <li v-for="ev in state.activities" :key="ev.id" :data-kind="ev.kind">
          <span class="activity-at">{{ ev.at }}</span>
          <span class="activity-kind">{{ ev.kind }}</span>
          <span class="activity-message">{{ ev.message }}</span>
        </li>
      </ol>
    </section>

    <!-- 登记批次弹窗 -->
    <div v-if="activeModal === 'batch'" class="modal-backdrop" data-testid="batch-modal" @click.self="closeModal">
      <form class="modal" role="dialog" aria-modal="true" aria-labelledby="batch-modal-title" @submit.prevent="submitBatch">
        <h3 id="batch-modal-title">登记印制与回收批次</h3>
        <label class="create-field"><span>批次代号 *</span>
          <input v-model="batchForm.code" data-testid="create-code" required placeholder="如 PC-2612-C" />
        </label>
        <label class="create-field"><span>卷号 *</span>
          <input v-model="batchForm.paperNo" data-testid="create-paper" required placeholder="如 SJ-2026-12（同卷多批共用）" />
        </label>
        <label class="create-field"><span>领用单位（内部）*</span>
          <input v-model="batchForm.unit" data-testid="create-unit" required placeholder="虚构学校，如 北辰中学" />
        </label>
        <label class="create-field"><span>校内别名</span>
          <input v-model="batchForm.alias" data-testid="create-alias" placeholder="如 北校 / 东校" />
        </label>
        <div class="form-grid-2">
          <label class="create-field"><span>印制数量 *</span>
            <input v-model="batchForm.printed" data-testid="create-printed" type="number" min="0" step="1" required />
          </label>
          <label class="create-field"><span>已确认回收数量</span>
            <input v-model="batchForm.returned" data-testid="create-returned" type="number" min="0" step="1" />
          </label>
        </div>
        <label class="create-field"><span>备注</span>
          <input v-model="batchForm.note" data-testid="create-note" />
        </label>
        <p class="modal-hint">印 40 回 40 时差额为零，交接单不会产生续办事项；回收数量不得超过印制数量。</p>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeModal">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-batch">确认登记</button>
        </div>
      </form>
    </div>

    <!-- 登记纸据弹窗 -->
    <div v-if="activeModal === 'receipt'" class="modal-backdrop" data-testid="receipt-modal" @click.self="closeModal">
      <form class="modal" role="dialog" aria-modal="true" aria-labelledby="receipt-modal-title" @submit.prevent="submitReceipt">
        <h3 id="receipt-modal-title">登记签收纸据（到站凭证）</h3>
        <label class="create-field"><span>纸据号（留空自动生成）</span>
          <input v-model="receiptForm.id" data-testid="receipt-id" placeholder="如 PZ-261211-01" />
        </label>
        <label class="create-field"><span>卷号 *</span>
          <input v-model="receiptForm.paperNo" data-testid="receipt-paper" required />
        </label>
        <div class="form-grid-2">
          <label class="create-field"><span>接收站 *</span>
            <input v-model="receiptForm.station" data-testid="receipt-station" required placeholder="如 城北回收接收站" />
          </label>
          <label class="create-field"><span>数量 *</span>
            <input v-model="receiptForm.qty" data-testid="receipt-qty" type="number" min="1" step="1" required />
          </label>
        </div>
        <div class="form-grid-2">
          <label class="create-field"><span>签收人 *</span>
            <input v-model="receiptForm.signedBy" data-testid="receipt-signed-by" required />
          </label>
          <label class="create-field"><span>签收时间</span>
            <input v-model="receiptForm.signedAt" data-testid="receipt-signed-at" placeholder="2026-12-11 09:20" />
          </label>
        </div>
        <label class="create-field checkbox-field">
          <input v-model="receiptForm.bagged" type="checkbox" data-testid="receipt-bagged" />
          <span>该纸据已分袋（剧本中的 20 份为未分袋，请勿勾选）</span>
        </label>
        <label class="create-field"><span>纸据说明</span>
          <input v-model="receiptForm.note" data-testid="receipt-note" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeModal">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-receipt">确认登记纸据</button>
        </div>
      </form>
    </div>

    <!-- 按袋认领弹窗 -->
    <div v-if="activeModal === 'bag'" class="modal-backdrop" data-testid="bag-modal" @click.self="closeModal">
      <form class="modal" role="dialog" aria-modal="true" aria-labelledby="bag-modal-title" @submit.prevent="submitBag">
        <h3 id="bag-modal-title">按袋认领（未分袋到站量归属批次）</h3>
        <p class="modal-hint">每一次认领都受纸据剩余量与批次缺口双重上限约束；同一纸据的 20 份在后续对账中只计一次。</p>
        <label class="create-field"><span>签收纸据 *</span>
          <select v-model="bagForm.receiptId" data-testid="bag-receipt">
            <option v-for="r in state.receipts" :key="r.id" :value="r.id">
              {{ r.id }} · {{ r.qty }} 份 · 已认领 {{ r.claimedQty }}
            </option>
          </select>
        </label>
        <div class="form-grid-2">
          <label class="create-field"><span>袋号 *</span>
            <input v-model="bagForm.bagCode" data-testid="bag-bag-code" required placeholder="如 DAI-2612-01" />
          </label>
          <label class="create-field"><span>认领到批次 *</span>
            <select v-model="bagForm.batchCode" data-testid="bag-batch">
              <option v-for="b in state.batches" :key="b.code" :value="b.code">
                {{ b.code }}（{{ b.alias || b.unit }}）缺口 {{ Math.max(0, b.printed - b.confirmedReturned) }}
              </option>
            </select>
          </label>
        </div>
        <label class="create-field"><span>本次认领数量 *</span>
          <input v-model="bagForm.qty" data-testid="bag-qty" type="number" min="1" step="1" required />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeModal">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-bag-claim">提交按袋认领</button>
        </div>
      </form>
    </div>

    <!-- 旧凭条补认弹窗 -->
    <div v-if="activeModal === 'legacy'" class="modal-backdrop" data-testid="legacy-modal" @click.self="closeModal">
      <form class="modal" role="dialog" aria-modal="true" aria-labelledby="legacy-modal-title" @submit.prevent="submitLegacy">
        <h3 id="legacy-modal-title">旧台账凭条补认至历史批次</h3>
        <p class="modal-hint">
          凭条 {{ legacyVoucherId }} 只记卷号、没有批次代号；补认只写入所选历史批次，当前两批与当前交接单不会改动。
        </p>
        <label class="create-field"><span>选择有凭证的历史批次 *</span>
          <select v-model="legacyTarget" data-testid="legacy-target-select">
            <option v-for="h in state.historicalBatches" :key="h.code" :value="h.code">
              {{ h.code }} · {{ h.paperNo }} · 印 {{ h.printed }} 已认 {{ h.confirmedReturned }}
            </option>
          </select>
        </label>
        <p class="modal-hint" data-testid="legacy-voucher-qty">
          凭条归还量：<strong>{{ legacyVoucherQty }}</strong> 份，补认后该历史批次已确认归还量增加且只计一次。
        </p>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeModal">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-legacy-recognize">确认补认</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'

import {
  allocateBagClaim,
  bringReceiptToHandover,
  closeBatch,
  closeHandover,
  createClaimOrder,
  getHandoverView,
  recognizeLegacyVoucher,
  registerBatch,
  registerReceipt,
  submitJointDunning,
} from '@/recovery-desk/domain'
import { loadRecovery, persistRecovery, resetRecovery } from '@/recovery-desk/store'
import type { RecoveryState } from '@/recovery-desk/types'

type ModalKind = 'batch' | 'receipt' | 'bag' | 'legacy' | null

const state = ref<RecoveryState>(loadRecovery())
const activeHandoverId = ref<string>(state.value.handovers[0]?.id ?? '')
const activeModal = ref<ModalKind>(null)
const notice = ref<{ ok: boolean; text: string } | null>(null)
const attachReceiptId = ref('')
const legacyVoucherId = ref('')
const legacyTarget = ref('')

const batchForm = reactive({ code: '', paperNo: '', unit: '', alias: '', printed: '40', returned: '40', note: '' })
const receiptForm = reactive({
  id: '', paperNo: 'SJ-2026-12', station: '城北回收接收站', qty: '20',
  signedBy: '接收站值班员 岑岭', signedAt: '2026-12-11 09:20', bagged: false,
  note: '同一接收站收到未分袋的 20 份，已签纸据只证明到站。',
})
const bagForm = reactive({ receiptId: '', bagCode: '', batchCode: '', qty: '20' })

const view = computed(() =>
  activeHandoverId.value ? getHandoverView(state.value, activeHandoverId.value) : null,
)

const sheetOrders = computed(() =>
  state.value.orders.filter((o) => o.handoverId === activeHandoverId.value),
)

const unattachedReceipts = computed(() => {
  const attached = new Set(view.value?.pools.map((p) => p.receipt.id) ?? [])
  return state.value.receipts.filter((r) => !attached.has(r.id))
})

const legacyVoucherQty = computed(
  () => state.value.legacyVouchers.find((v) => v.id === legacyVoucherId.value)?.qty ?? 0,
)

const stats = computed(() => ({
  batchCount: state.value.batches.length,
  pendingReturn: state.value.batches.reduce((sum, b) => sum + Math.max(0, b.printed - b.confirmedReturned), 0),
  arrived: state.value.receipts.reduce((sum, r) => sum + r.qty, 0),
  pendingClaim: state.value.receipts.reduce((sum, r) => sum + Math.max(0, r.qty - r.claimedQty), 0),
  dunningQty: state.value.orders
    .filter((o) => o.type === '联合催收' && o.status !== '已结清')
    .reduce((sum, o) => sum + o.qty, 0),
  claimQty: state.value.orders
    .filter((o) => o.type === '补认领单' && o.status !== '已结清')
    .reduce((sum, o) => sum + o.qty, 0),
}))

function showNotice(ok: boolean, text: string) {
  notice.value = { ok, text }
}

/** 执行领域动作并落盘；校验失败时领域返回原 state，这里也安全持久化。 */
function applyAction(fn: () => { state: RecoveryState; result: { ok: boolean; message: string } }) {
  const outcome = fn()
  persistRecovery(outcome.state)
  state.value = outcome.state
  showNotice(outcome.result.ok, outcome.result.message)
  return outcome.result.ok
}

function openHandover(id: string) {
  activeHandoverId.value = id
  attachReceiptId.value = ''
  showNotice(true, `已打开交接单 ${id}，请核对已到站、待回、待认领分列数量`)
}

function onReset() {
  if (!window.confirm('确定重置差额台剧本？当前交接单、单据、认领与补认操作都会清空并回到虚构初始数据。')) return
  state.value = resetRecovery()
  activeHandoverId.value = state.value.handovers[0]?.id ?? ''
  attachReceiptId.value = ''
  showNotice(true, '差额台已重置为初始虚构剧本（北校/东校同卷、未分袋 20 份纸据、旧凭条待补认）')
}

function openBatchModal() {
  Object.assign(batchForm, { code: '', paperNo: '', unit: '', alias: '', printed: '40', returned: '40', note: '' })
  activeModal.value = 'batch'
}

function submitBatch() {
  const ok = applyAction(() => registerBatch(state.value, { ...batchForm }))
  if (ok) closeModal()
}

function openReceiptModal() {
  Object.assign(receiptForm, {
    id: '', paperNo: 'SJ-2026-12', station: '城北回收接收站', qty: '20',
    signedBy: '接收站值班员 岑岭', signedAt: '2026-12-11 09:20', bagged: false,
    note: '同一接收站收到未分袋的 20 份，已签纸据只证明到站。',
  })
  activeModal.value = 'receipt'
}

function submitReceipt() {
  const ok = applyAction(() => registerReceipt(state.value, { ...receiptForm }))
  if (ok) closeModal()
}

function onAttach() {
  if (!attachReceiptId.value || !activeHandoverId.value) return
  applyAction(() => bringReceiptToHandover(state.value, activeHandoverId.value, attachReceiptId.value))
  attachReceiptId.value = ''
}

function onAttachReceiptRow(receiptId: string) {
  if (!activeHandoverId.value) return
  applyAction(() => bringReceiptToHandover(state.value, activeHandoverId.value, receiptId))
}

function onJointDunning() {
  if (!activeHandoverId.value) return
  applyAction(() => submitJointDunning(state.value, activeHandoverId.value))
}

function onClaimOrder() {
  if (!activeHandoverId.value) return
  applyAction(() => createClaimOrder(state.value, activeHandoverId.value))
}

function openBagModal(presetReceiptId?: string) {
  const receiptId = presetReceiptId || view.value?.pools[0]?.receipt.id || state.value.receipts[0]?.id || ''
  const receipt = state.value.receipts.find((r) => r.id === receiptId)
  const batchCode = view.value?.lines.find((l) => l.pendingReturn > 0)?.batch.code
    || view.value?.lines[0]?.batch.code
    || state.value.batches[0]?.code
    || ''
  const usedBags = state.value.bagClaims.filter((c) => c.receiptId === receiptId).length
  Object.assign(bagForm, {
    receiptId,
    bagCode: `DAI-${receiptId || 'R'}-${String(usedBags + 1).padStart(2, '0')}`,
    batchCode,
    qty: receipt ? String(receipt.qty - receipt.claimedQty) : '20',
  })
  activeModal.value = 'bag'
}

function submitBag() {
  const ok = applyAction(() => allocateBagClaim(state.value, { ...bagForm }))
  if (ok) closeModal()
}

function onCloseBatch(code: string) {
  applyAction(() => closeBatch(state.value, code))
}

function onCloseHandover() {
  if (!activeHandoverId.value) return
  applyAction(() => closeHandover(state.value, activeHandoverId.value))
}

function openLegacyModal(voucherId: string) {
  legacyVoucherId.value = voucherId
  legacyTarget.value = state.value.historicalBatches[0]?.code ?? ''
  activeModal.value = 'legacy'
}

function submitLegacy() {
  const ok = applyAction(() => recognizeLegacyVoucher(state.value, legacyVoucherId.value, legacyTarget.value))
  if (ok) closeModal()
}

function closeModal() {
  activeModal.value = null
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && activeModal.value) closeModal()
}

function handoverStatusClass(status: string): string {
  if (status === '待处理') return 'warn'
  if (status === '已结批') return 'ok'
  return 'info'
}

function orderStatusClass(status: string): string {
  if (status === '已结清') return 'ok'
  if (status === '已发出') return 'warn'
  return 'info'
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.rd-page { max-width: 1400px; }
.pass-banner {
  display: flex; gap: 14px; align-items: flex-start;
  background: #fdf3e7; border: 1px solid #e7c9a3; border-left: 5px solid #ab6e29;
  border-radius: 10px; padding: 14px 16px; margin: 14px 0 18px; font-size: 13px; line-height: 1.8;
}
.pass-badge {
  flex: none; background: #ef4444; color: #fff; font-weight: 800; font-size: 12px;
  border-radius: 6px; padding: 3px 9px; letter-spacing: 0.08em; margin-top: 2px;
}
.banner-link { margin-left: 8px; white-space: nowrap; }
.rd-card {
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px;
  padding: 16px 18px; margin: 16px 0;
}
.rd-card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.rd-section-title { margin: 0 0 12px; font-size: 17px; color: #175849; }
.rd-hint { font-size: 12px; color: var(--muted, #50665e); }
.desk-feedback { border-radius: 8px; padding: 10px 14px; font-size: 13px; margin: 0 0 12px; }
.desk-feedback.ok { background: #e6ede7; border: 1px solid #b9d2c4; color: #163e32; }
.desk-feedback.error { background: #fdeceb; border: 1px solid #f3b4ae; color: #b42318; }
.pending { color: #b42318; }
.warn { color: #9a4b12; }
.muted { color: var(--muted, #50665e); }
.muted-num { color: #94a3b8; text-align: center; }
.link:disabled { opacity: .38; cursor: not-allowed; text-decoration: none; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.batch-code { font-family: 'IBM Plex Mono', monospace; white-space: nowrap; }
.alias-tag, .pool-tag, .no-batch-tag {
  display: inline-block; margin-left: 6px; font-family: inherit; font-size: 11px; font-weight: 600;
  border-radius: 4px; padding: 1px 6px; vertical-align: middle;
}
.alias-tag { background: #dce9cc; color: #163e32; }
.pool-tag { background: #fde7d3; color: #9a4b12; }
.no-batch-tag { background: #eef2f7; color: #50665e; }
.internal-cell { color: #334155; }
.status-pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.status-pill.ok { background: #dce9cc; color: #163e32; }
.status-pill.warn { background: #fde7d3; color: #9a4b12; }
.status-pill.info { background: #dce9f5; color: #1d4e89; }
.handover-list { display: flex; flex-direction: column; gap: 10px; }
.handover-chip {
  display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  border: 1px solid var(--border, #cfdbd5); border-radius: 10px; padding: 12px 14px; background: #f8faf9;
}
.handover-chip.active { border-color: #175849; box-shadow: 0 0 0 2px rgba(23, 88, 73, 0.15); }
.handover-chip-main { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 4px; }
.handover-chip-meta { font-size: 12px; color: var(--muted, #50665e); }
.handover-sheet { border-top: 4px solid #175849; }
.sheet-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.sheet-head h3 { margin: 0; font-size: 19px; color: #175849; }
.sheet-sub { margin: 6px 0 0; font-size: 13px; color: var(--muted, #50665e); }
.sheet-totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 14px 0; }
.sheet-total { background: #f4f7f4; border: 1px solid #dce6df; border-radius: 10px; padding: 10px 14px; display: flex; flex-direction: column; gap: 4px; }
.sheet-total span { font-size: 12px; color: var(--muted, #50665e); }
.sheet-total strong { font-size: 24px; font-family: 'IBM Plex Mono', monospace; }
.sheet-total.formula { background: #eef4ee; }
.sheet-table td, .sheet-table th { font-size: 13px; }
.pool-line { background: #fffaf3; }
.open-items { margin: 14px 0; border: 1px dashed #c9b48f; border-radius: 10px; padding: 12px 16px; background: #fffdf8; }
.open-items h4 { margin: 0 0 8px; font-size: 14px; color: #7a5418; }
.open-items ul { margin: 0; padding-left: 20px; line-height: 1.9; font-size: 13px; }
.no-items { margin: 0; color: #163e32; font-weight: 600; font-size: 14px; }
.sheet-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; margin-top: 14px; }
.attach-box { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-right: auto; }
.attach-label { font-size: 12px; color: var(--muted, #50665e); display: flex; flex-direction: column; gap: 4px; }
.attach-box select, .modal select {
  font: inherit; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; min-height: 40px;
}
.order-list { margin-top: 18px; border-top: 1px solid var(--border, #cfdbd5); padding-top: 14px; }
.order-list h4 { margin: 0 0 10px; font-size: 14px; color: #344e40; }
.order-card { border: 1px solid var(--border, #cfdbd5); border-left: 5px solid #94a3b8; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; background: #fbfdfb; }
.order-card.dunning { border-left-color: #b42318; }
.order-card.claim { border-left-color: #ab6e29; }
.order-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.order-type-badge { font-size: 12px; font-weight: 700; border-radius: 4px; padding: 2px 8px; }
.order-type-badge.dunning { background: #fdeceb; color: #b42318; }
.order-type-badge.claim { background: #fde7d3; color: #9a4b12; }
.order-id { font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
.order-qty { font-weight: 700; font-size: 14px; }
.order-summary { margin: 8px 0 4px; font-size: 13px; line-height: 1.75; }
.order-meta { margin: 0; font-size: 12px; color: var(--muted, #50665e); }
.sub-title { font-size: 14px; margin: 18px 0 8px; color: #344e40; }
.activity-log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.activity-log li { display: grid; grid-template-columns: 150px 64px 1fr; gap: 10px; font-size: 13px; line-height: 1.7; padding: 8px 10px; background: #f8faf9; border: 1px solid #e6ede7; border-radius: 8px; }
.activity-at { color: var(--muted, #50665e); font-family: 'IBM Plex Mono', monospace; font-size: 12px; }
.activity-kind { font-weight: 700; color: #175849; }
.form-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.checkbox-field { display: flex; flex-direction: row !important; align-items: center; gap: 8px; }
.checkbox-field input { width: auto !important; }
.modal-hint { font-size: 12px; color: var(--muted, #50665e); line-height: 1.7; background: #f4f7f4; border-radius: 8px; padding: 8px 10px; margin: 6px 0 12px; }
@media (max-width: 720px) {
  .form-grid-2 { grid-template-columns: 1fr; }
  .activity-log li { grid-template-columns: 1fr; gap: 2px; }
  .attach-box { margin-right: 0; width: 100%; }
}
</style>
