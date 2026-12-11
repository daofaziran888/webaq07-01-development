import { buildPublicHtml, buildPublicView, cloneState } from './domain'
import { SEED_RECOVERY_STATE } from './seed'
import type { PublicViewModel, RecoveryState } from './types'

// 差额台独立持久化键；与通用工作台的 exam-proof-desk:entries 分开，
// 旧台账/通用模块的种子改动不会影响交接单状态。
const STORAGE_KEY = 'exam-proof-desk:recovery-desk:v1'

function readStorage(): RecoveryState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return cloneState(SEED_RECOVERY_STATE)
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    const seeded = cloneState(SEED_RECOVERY_STATE)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as RecoveryState
    if (!parsed || !Array.isArray(parsed.batches) || !Array.isArray(parsed.handovers)) {
      throw new Error('bad state')
    }
    return parsed
  } catch {
    const seeded = cloneState(SEED_RECOVERY_STATE)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
}

let cache: RecoveryState | null = null

export function loadRecovery(): RecoveryState {
  if (cache === null) cache = readStorage()
  return cache
}

export function persistRecovery(state: RecoveryState): void {
  cache = state
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }
}

export function resetRecovery(): RecoveryState {
  const seeded = cloneState(SEED_RECOVERY_STATE)
  persistRecovery(seeded)
  return seeded
}

export function recoveryStorageKey(): string {
  return STORAGE_KEY
}

export function publicViewModel(state: RecoveryState = loadRecovery()): PublicViewModel {
  return buildPublicView(state)
}

export function downloadPublicHtml(state: RecoveryState = loadRecovery()): {
  filename: string
  content: string
} {
  const view = buildPublicView(state)
  return { filename: '印制回收数量对账公示.html', content: buildPublicHtml(view) }
}

export function triggerPublicHtmlDownload(state: RecoveryState = loadRecovery()): void {
  const { filename, content } = downloadPublicHtml(state)
  const blob = new Blob([`﻿${content}`], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}
