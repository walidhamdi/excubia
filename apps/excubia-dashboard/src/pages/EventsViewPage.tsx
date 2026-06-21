import { useState } from 'react'
import { C, sensorIcon } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import type { Event } from '../types/domain'

export function EventsViewPage({ events }: { events: Event[] }) {
  const [sensorFilter, setSensorFilter] = useState('ALL')
  const filtered = sensorFilter === 'ALL' ? events : events.filter(e => e.sensorType === sensorFilter)
  const sensorTypes = ['ALL', ...new Set(events.map(e => e.sensorType))]
  return (
    <div>
      <SectionHeader title="Événements capteurs" subtitle={`${events.length} événements récents`} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {sensorTypes.map(s => (
          <Btn key={s} onClick={() => setSensorFilter(s)} variant={sensorFilter === s ? 'filled' : 'outline'} size="sm">
            {s === 'ALL' ? '📡 Tous' : `${sensorIcon[s] || '📡'} ${s}`}
          </Btn>
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {filtered.map(e => (
          <Card key={e.id} style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span style={{ fontSize: 22 }}>{sensorIcon[e.sensorType] || '📡'}</span>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, color: C.wh, fontSize: 13 }}>{e.machine?.name}</span>
                  <span style={{ color: C.td, fontSize: 11 }}>📍 {e.machine?.zone}</span>
                  <Badge text={e.sensorType} color={C.cy} />
                  <span style={{ color: e.state === 'ERROR' || e.state === 'RED' || e.state === 'OVERCURRENT' || e.state === 'ANOMALY' ? C.rd : e.state === 'WARNING' || e.state === 'ORANGE' ? C.am : C.gn, fontSize: 12, fontWeight: 600 }}>{e.state}</span>
                </div>
                <div style={{ fontSize: 11, color: C.td, marginTop: 2 }}>{JSON.stringify(e.data)}</div>
              </div>
              <span style={{ fontSize: 11, color: C.td }}>{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="📡" text="Aucun événement" />}
      </div>
    </div>
  )
}
