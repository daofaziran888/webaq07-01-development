import { createRouter, createWebHistory } from 'vue-router'

import PrintProofs from '@/views/PrintProofs.vue'
import Overview from '@/views/Overview.vue'
import PublicReconciliation from '@/views/PublicReconciliation.vue'
import RecoveryDesk from '@/views/RecoveryDesk.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/print-proofs', name: 'print-proofs', component: PrintProofs },
    { path: '/recovery-desk', name: 'recovery-desk', component: RecoveryDesk },
    { path: '/public-recovery', name: 'public-recovery', component: PublicReconciliation },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
