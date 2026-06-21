import { useState, useEffect } from 'react'
import { C } from '../constants/colors'
import type { Machine } from '../types/domain'

export function SleepBanner({ machines, onSelectMachine }: { machines: Machine[]; onSelectMachine: (id: string) => void }) {
  const [, setTick] = useState(0)

  // Refresh toutes les 30s pour mettre à jour les compte à rebours
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30000)
    return () => clearInterval(t)
  }, [])

  const sleepingMachines = machines.filter(m => m.sleepMode)
  if (sleepingMachines.length === 0) return null

  // Helper pour formater le temps restant
  const formatRemaining = (m: Machine): { text: string; expired: boolean } => {
    if (!m.sleepExpectedEndAt) return { text: '∞ Manuel', expired: false }
    const remainingMs = new Date(m.sleepExpectedEndAt).getTime() - Date.now()
    if (remainingMs <= 0) {
      const overMin = Math.abs(Math.round(remainingMs / 60000))
      return { text: `DÉPASSÉ +${overMin}min`, expired: true }
    }
    const remainingMin = Math.round(remainingMs / 60000)
    const h = Math.floor(remainingMin / 60)
    const m_ = remainingMin % 60
    return { text: h > 0 ? `${h}h ${m_}min` : `${m_}min`, expired: false }
  }

  const hasExpired = sleepingMachines.some(m => {
    if (!m.sleepExpectedEndAt) return false
    return new Date(m.sleepExpectedEndAt).getTime() < Date.now()
  })

  return (
    <div style={{
      background: hasExpired ? `${C.rd}20` : `${C.am}15`,
      borderLeft: `4px solid ${hasExpired ? C.rd : C.am}`,
      padding: '12px 20px',
      marginBottom: 16,
      borderRadius: 8,
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      flexWrap: 'wrap',
    }}>
      <div style={{ fontSize: 22 }}>{hasExpired ? '⚠️' : '💤'}</div>
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ color: hasExpired ? C.rd : C.am, fontWeight: 700, fontSize: 14 }}>
          {sleepingMachines.length} machine{sleepingMachines.length > 1 ? 's' : ''} en sommeil
          {hasExpired && ' — DURÉE DÉPASSÉE'}
        </div>
        <div style={{ display: 'flex', gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
          {sleepingMachines.map(m => {
            const r = formatRemaining(m)
            return (
              <button
                key={m.id}
                onClick={() => onSelectMachine(m.id)}
                style={{
                  background: 'transparent',
                  border: `1px solid ${r.expired ? C.rd : C.am}40`,
                  color: r.expired ? C.rd : C.am,
                  padding: '4px 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {m.name} • {r.text}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
