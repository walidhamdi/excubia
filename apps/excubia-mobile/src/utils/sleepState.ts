import type { Machine } from '../types/domain'

export type SleepState = 'none' | 'sleeping' | 'overdue'

export function getSleepState(m?: Machine | null): SleepState {
  if (!m || !m.sleepMode) return 'none'
  if (!m.sleepExpectedEndAt) return 'sleeping' // ∞ Manuel
  return new Date(m.sleepExpectedEndAt).getTime() < Date.now() ? 'overdue' : 'sleeping'
}

export function fmtSleepRemaining(m?: Machine | null, now: number = Date.now()): string {
  if (!m?.sleepExpectedEndAt) return '∞ Manuel'
  const diff = new Date(m.sleepExpectedEndAt).getTime() - now
  const abs = Math.abs(diff)
  const h = Math.floor(abs / 3600000)
  const min = Math.floor((abs % 3600000) / 60000)
  const prefix = diff < 0 ? '+' : ''
  if (h > 0) return `${prefix}${h}h ${min}min`
  return `${prefix}${min}min`
}
