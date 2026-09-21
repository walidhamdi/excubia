import { C, statusColor, statusLabel, priorityColor, ticketStatusColor, sensorIcon } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { getSleepState } from '../utils/sleepState'
import { DashboardAnalytics } from '../components/DashboardAnalytics'
import type { Machine, Ticket, Event } from '../types/domain'
import { displayState } from '../types/domain'

export function DashboardPage({ machines, tickets, events, openTickets, errorMachines, zones: _zones, onSelectMachine, selectedCompanyId, onOpenAnalytics, superAdmin }: {
  machines: Machine[]; tickets: Ticket[]; events: Event[]; openTickets: Ticket[]; errorMachines: Machine[]; zones: string[]
  onSelectMachine: (id: string) => void
  selectedCompanyId: string
  onOpenAnalytics: () => void
  /** Passe tel quel au résumé Analytics, qui décide seul quoi en faire. */
  superAdmin?: boolean
}) {
  return (
    <div>
      <SectionHeader title="Dashboard" subtitle="Vue d'ensemble en temps réel" />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
        <StatCard label="Machines" value={machines.length} color={C.wh} icon="🏭" />
        <StatCard label="Tickets ouverts" value={openTickets.length} color={openTickets.length > 0 ? C.am : C.gn} icon="🎫" />
        <StatCard label="Événements 24h" value={events.length} color={C.cy} icon="📡" />
        <StatCard label="En erreur" value={errorMachines.length} color={errorMachines.length > 0 ? C.rd : C.gn} icon="🔴" />
      </div>

      {/* Machines par zone */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: 12, marginBottom: 16 }}>
        {machines.map(m => {
          const machineEvents = events.filter(e => e.machine?.id === m.id)
          const currentEvents = machineEvents.filter(e => e.sensorType === 'CURRENT').slice(0, 15).reverse()
          const vibEvents = machineEvents.filter(e => e.sensorType === 'VIBRATION').slice(0, 15).reverse()
          const lastCurrent = currentEvents.length > 0 ? (currentEvents[currentEvents.length - 1].data as any)?.rms || 0 : null
          const lastVib = vibEvents.length > 0 ? (vibEvents[vibEvents.length - 1].data as any)?.anomaly_score || 0 : null
          const machineTickets = tickets.filter(t => t.machine?.id === m.id && ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status))

          const sparkline = (data: number[], color: string, max?: number) => {
            if (data.length < 2) return null
            const h = 20
            const w = 80
            const maxVal = max || Math.max(...data, 1)
            const points = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - (v / maxVal) * h}`).join(' ')
            return (
              <svg width={w} height={h} style={{ display: 'inline-block', verticalAlign: 'middle' }}>
                <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            )
          }

          const sleepState = getSleepState(m)
          const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[displayState(m)] || C.td)
          const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
          return (
            <Card key={m.id} onClick={() => onSelectMachine(m.id)} className={sleepClass} style={{ cursor: 'pointer', borderLeft: `3px solid ${sleepBorderColor}`, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ color: C.wh, fontSize: 14, fontWeight: 700 }}>
                    {m.name}
                    {sleepState === 'overdue' && <span style={{ marginLeft: 8, color: C.rd, fontSize: 11 }}>💤 OUBLIÉ</span>}
                    {sleepState === 'sleeping' && <span style={{ marginLeft: 8, color: C.am, fontSize: 11 }}>💤 SOMMEIL</span>}
                  </div>
                  <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>{m.brand} • {m.zone} • {m.line || '—'} {(m.config as any)?.jetsonIp ? '🟢' : '⏳'}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <Badge text={statusLabel[displayState(m)] ?? displayState(m)} color={statusColor[displayState(m)] || C.td} />
                  {machineTickets.length > 0 && <Badge text={`${machineTickets.length} ticket${machineTickets.length > 1 ? 's' : ''}`} color={C.rd} />}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', background: C.s2, borderRadius: 6 }}>
                  <span style={{ fontSize: 12 }}>⚡</span>
                  <span style={{ color: lastCurrent !== null ? (lastCurrent > 8 ? C.rd : lastCurrent > 5 ? C.am : C.gn) : C.td, fontSize: 13, fontWeight: 700, minWidth: 45 }}>
                    {lastCurrent !== null ? `${lastCurrent.toFixed(1)}A` : '—'}
                  </span>
                  {sparkline(currentEvents.map(e => (e.data as any)?.rms || 0), lastCurrent && lastCurrent > 8 ? C.rd : C.cy)}
                  <span style={{ marginLeft: 'auto' }}>
                    {lastCurrent !== null ? (lastCurrent > 8 ? <span style={{ color: C.rd, fontSize: 10, fontWeight: 600 }}>🔴 ALERTE</span> : lastCurrent > 5 ? <span style={{ color: C.am, fontSize: 10, fontWeight: 600 }}>⚠️</span> : <span style={{ color: C.gn, fontSize: 10, fontWeight: 600 }}>✅</span>) : <span style={{ color: C.td, fontSize: 10 }}>—</span>}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', background: C.s2, borderRadius: 6 }}>
                  <span style={{ fontSize: 12 }}>📳</span>
                  <span style={{ color: lastVib !== null ? (lastVib > 0.8 ? C.rd : lastVib > 0.5 ? C.am : C.gn) : C.td, fontSize: 13, fontWeight: 700, minWidth: 45 }}>
                    {lastVib !== null ? lastVib.toFixed(2) : '—'}
                  </span>
                  {sparkline(vibEvents.map(e => (e.data as any)?.anomaly_score || 0), lastVib && lastVib > 0.8 ? C.rd : '#f97316', 1)}
                  <span style={{ marginLeft: 'auto' }}>
                    {lastVib !== null ? (lastVib > 0.8 ? <span style={{ color: C.rd, fontSize: 10, fontWeight: 600 }}>🔴 ANOMALIE</span> : lastVib > 0.5 ? <span style={{ color: C.am, fontSize: 10, fontWeight: 600 }}>⚠️</span> : <span style={{ color: C.gn, fontSize: 10, fontWeight: 600 }}>✅</span>) : <span style={{ color: C.td, fontSize: 10 }}>—</span>}
                  </span>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {/* Tickets + Events */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16 }}>
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🎫 Tickets récents</h3>
          {tickets.slice(0, 5).map(t => (
            <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: C.s2, borderRadius: 6, marginBottom: 4 }}>
              <div>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{t.machine?.name} {t.inconsistencyDetected && <span style={{ color: C.rd }}>⚠️</span>}</div>
                <div style={{ color: C.td, fontSize: 10 }}>{t.errorCode && `#${t.errorCode} `}{t.description?.substring(0, 30)}</div>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
              </div>
            </div>
          ))}
          {tickets.length === 0 && <EmptyState icon="🎫" text="Aucun ticket" />}
        </Card>
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Événements récents</h3>
          {events.slice(0, 8).map(e => (
            <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 10px', background: C.s2, borderRadius: 6, marginBottom: 4 }}>
              <span style={{ fontSize: 16 }}>{sensorIcon[e.sensorType] || '📡'}</span>
              <span style={{ color: C.wh, fontSize: 11, fontWeight: 600, flex: 1 }}>{e.machine?.name}</span>
              <Badge text={e.sensorType} color={C.cy} />
              <span style={{ color: e.state === 'ERROR' || e.state === 'RED' ? C.rd : e.state === 'WARNING' || e.state === 'ORANGE' ? C.am : C.gn, fontSize: 11, fontWeight: 600 }}>{e.state}</span>
              <span style={{ color: C.td, fontSize: 10 }}>{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
          ))}
        </Card>
      </div>

      {/* Résumé Analytics — bloc séparé, scopé comme le reste de l'écran. */}
      <DashboardAnalytics selectedCompanyId={selectedCompanyId} onOpenDetail={onOpenAnalytics} superAdmin={superAdmin} />
    </div>
  )
}
