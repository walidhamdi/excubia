import { useState } from 'react'
import { C, statusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { SectionHeader } from '../components/ui/SectionHeader'
import { getSleepState } from '../utils/sleepState'
import type { Machine } from '../types/domain'

export function MachinesViewPage({ machines, zones, onSelectMachine }: { machines: Machine[]; zones: string[]; onSelectMachine: (id: string) => void }) {
  const [zoneFilter, setZoneFilter] = useState('ALL')
  const filtered = zoneFilter === 'ALL' ? machines : machines.filter(m => m.zone === zoneFilter)

  return (
    <div>
      <SectionHeader title="Machines" subtitle={`${machines.length} machines • ${zones.length} zones`} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        <Btn onClick={() => setZoneFilter('ALL')} variant={zoneFilter === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes ({machines.length})</Btn>
        {zones.map(z => (
          <Btn key={z} onClick={() => setZoneFilter(z)} variant={zoneFilter === z ? 'filled' : 'outline'} size="sm">
            📍 {z} ({machines.filter(m => m.zone === z).length})
          </Btn>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {filtered.map(m => {
         const sleepState = getSleepState(m)
         const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[m.status] || C.td)
         const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
         return (
         <Card key={m.id} onClick={() => onSelectMachine(m.id)} className={sleepClass} style={{ cursor: 'pointer', borderLeft: `3px solid ${sleepBorderColor}`, borderTop: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined, borderRight: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined, borderBottom: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 700, color: C.wh, fontSize: 15 }}>{m.name}</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {sleepState === 'overdue' && <Badge text="💤 OUBLIÉ" color={C.rd} />}
                {sleepState === 'sleeping' && <Badge text="💤 SOMMEIL" color={C.am} />}
                <Badge text={m.status} color={statusColor[m.status] || C.td} />
              </div>
            </div>

            <div style={{ fontSize: 13, color: C.td, display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 4 }}>
              <div>Marque: <span style={{ color: C.t }}>{m.brand}</span></div>
              <div>Type: <span style={{ color: C.t }}>{m.type}</span></div>
              <div>Zone: <span style={{ color: C.cy }}>{m.zone}</span></div>
              <div>Ligne: <span style={{ color: C.t }}>{m.line || '—'}</span></div>
            </div>

            <div style={{ marginTop: 8, display: 'flex', gap: 4 }}>
              {(m.config as any)?.jetsonIp ? (
                <Badge text={`🖥️ Jetson ${(m.config as any).jetsonIp}`} color={C.cy} />
              ) : (
                <Badge text="⏳ Pas de Jetson" color={C.am} />
              )}
            </div>
          </Card>
        )})}
      </div>
    </div>
  )
}
