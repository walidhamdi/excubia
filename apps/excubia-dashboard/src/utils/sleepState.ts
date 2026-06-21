import type { Machine } from '../types/domain'

export type SleepState = 'none' | 'sleeping' | 'overdue'

export function getSleepState(machine: Machine): SleepState {
  if (!machine.sleepMode) return 'none'
  if (!machine.sleepExpectedEndAt) return 'sleeping'
  const end = new Date(machine.sleepExpectedEndAt).getTime()
  return end < Date.now() ? 'overdue' : 'sleeping'
}
