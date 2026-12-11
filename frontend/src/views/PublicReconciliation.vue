<template>
  <section class="public-page page" data-testid="public-reconciliation-page">
    <header class="page-head">
      <div>
        <h2>数量对账公示</h2>
        <p class="page-desc">
          按批次代号公示印制回收差额、已确认与待确认数量及实际可办理状态；数据来自试卷回收差额台，刷新或下载均取最新交接结果。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/recovery-desk" data-testid="goto-desk">进入回收差额台</RouterLink>
        <button class="btn" type="button" data-testid="public-refresh" @click="refresh">刷新公示</button>
        <button class="btn primary" type="button" data-testid="download-public-html" @click="downloadHtml">
          下载 HTML 公示
        </button>
      </div>
    </header>

    <div class="stat-row" aria-label="数量汇总">
      <article class="stat-card">
        <span class="stat-label">印制合计</span>
        <strong class="stat-value" data-testid="public-total-printed">{{ view.totals.printed }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已确认合计</span>
        <strong class="stat-value confirmed" data-testid="public-total-confirmed">{{ view.totals.confirmed }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">待确认（账面待回）</span>
        <strong class="stat-value pending" data-testid="public-total-pending">{{ view.totals.pending }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">到站待认领</span>
        <strong class="stat-value pending" data-testid="public-total-pending-claim">{{ view.totals.pendingClaim }}</strong>
      </article>
    </div>

    <section class="public-card" aria-labelledby="public-batch-title">
      <h3 id="public-batch-title">批次账目</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="public-batch-table">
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
            <tr
              v-for="row in view.rows"
              :key="row.batchCode"
              :data-testid="`public-row-${row.batchCode}`"
              :data-batch-code="row.batchCode"
            >
              <th scope="row" class="batch-code">{{ row.batchCode }}</th>
              <td>{{ row.paperNo }}</td>
              <td class="num">{{ row.printed }}</td>
              <td class="num confirmed" data-testid="public-confirmed">{{ row.confirmed }}</td>
              <td class="num pending" data-testid="public-pending">{{ row.pending }}</td>
              <td><span class="status-pill" :class="statusClass(row.statusText)">{{ row.statusText }}</span></td>
              <td>{{ row.actionable }}</td>
            </tr>
            <tr v-if="!view.rows.length">
              <td colspan="7" class="empty-state">暂无批次账目</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="public-card" aria-labelledby="public-receipt-title">
      <h3 id="public-receipt-title">到站签收纸据（未分袋待认领）</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="public-receipt-table">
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
            <tr v-for="r in view.receipts" :key="r.receiptId" :data-testid="`public-receipt-${r.receiptId}`">
              <th scope="row" class="batch-code">{{ r.receiptId }}</th>
              <td>{{ r.paperNo }}</td>
              <td class="num">{{ r.arrived }}</td>
              <td class="num pending">{{ r.pendingClaim }}</td>
              <td>{{ r.statusText }}</td>
            </tr>
            <tr v-if="!view.receipts.length">
              <td colspan="5" class="empty-state">暂无到站纸据</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="public-card" aria-labelledby="public-follow-title">
      <h3 id="public-follow-title">可续办事项</h3>
      <ul class="follow-list" data-testid="public-followups" role="list">
        <li v-for="(item, index) in view.followUps" :key="index">{{ item }}</li>
      </ul>
    </section>

    <p class="public-note" data-testid="public-privacy-note">
      本页为公开对账视图，仅展示批次代号、数量与实际可办理状态；学校领用去向、销毁安排等内部信息不在本页及下载 HTML 中展示。
    </p>

    <p v-if="message" class="feedback" role="status" data-testid="public-feedback">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'

import { buildPublicView } from '@/recovery-desk/domain'
import { loadRecovery, triggerPublicHtmlDownload } from '@/recovery-desk/store'
import type { PublicViewModel } from '@/recovery-desk/types'

const view = ref<PublicViewModel>(buildPublicView(loadRecovery()))
const message = ref('')

function refresh() {
  view.value = buildPublicView(loadRecovery())
  message.value = '公示已按差额台最新数据刷新'
}

function downloadHtml() {
  triggerPublicHtmlDownload(loadRecovery())
  message.value = '已下载《印制回收数量对账公示.html》（仅含公开字段）'
}

function statusClass(text: string): string {
  if (text.includes('结批') || text.includes('零')) return 'ok'
  if (text.includes('待确认')) return 'warn'
  return 'muted'
}

onMounted(refresh)
</script>

<style scoped>
.public-page { max-width: 1200px; }
.public-card {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 16px 18px;
  margin: 16px 0;
}
.public-card h3 { margin: 0 0 12px; font-size: 16px; color: #175849; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.confirmed { color: #175849; font-weight: 700; }
.pending { color: #b42318; font-weight: 700; }
.batch-code { font-family: 'IBM Plex Mono', monospace; white-space: nowrap; }
.status-pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.status-pill.ok { background: #dce9cc; color: #163e32; }
.status-pill.warn { background: #fde7d3; color: #9a4b12; }
.status-pill.muted { background: #eef2f7; color: #50665e; }
.follow-list { margin: 0; padding-left: 20px; line-height: 2; font-size: 14px; }
.public-note { color: var(--muted, #50665e); font-size: 12px; line-height: 1.7; }
.feedback { background: #e6ede7; border: 1px solid #cfdbd5; color: #163e32; border-radius: 8px; padding: 10px 14px; font-size: 13px; }
</style>
