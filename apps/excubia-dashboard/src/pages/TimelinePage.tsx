import { useState } from 'react'
import { C, sensorIcon, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { SectionHeader } from '../components/ui/SectionHeader'
import { EmptyState } from '../components/ui/EmptyState'
import type { Event, Machine, Ticket } from '../types/domain'

export function TimelinePage({ events, tickets, machines }: { events: Event[]; tickets: Ticket[]; machines: Machine[] }) {
  // Combiner événements et tickets en une seule timeline
  const timelineItems: { id: string; time: Date; type: string; icon: string; color: string; title: string; detail: string }[] = []

  // Événements capteurs
  events.forEach(e => {
    const isAlert = ['ERROR', 'RED', 'OVERCURRENT', 'ANOMALY'].includes(e.state)
    const isWarning = ['WARNING', 'ORANGE'].includes(e.state)
    timelineItems.push({
      id: 'e-' + e.id,
      time: new Date(e.createdAt),
      type: 'event',
      icon: isAlert ? '🔴' : isWarning ? '⚠️' : '🟢',
      color: isAlert ? C.rd : isWarning ? C.am : C.gn,
      title: `${e.machine?.name} → ${sensorIcon[e.sensorType] || '📡'} ${e.sensorType} ${e.state}`,
      detail: JSON.stringify(e.data).substring(0, 60),
    })
  })

  // Tickets
  tickets.forEach(t => {
    // Création
    timelineItems.push({
      id: 't-create-' + t.id,
      time: new Date(t.createdAt),
      type: 'ticket-create',
      icon: '🎫',
      color: C.am,
      title: `Ticket créé — ${t.machine?.name}`,
      detail: `${t.errorCode ? '#' + t.errorCode + ' ' : ''}${t.description || ''} | ${t.priority}`,
    })

    // Résolution
    if (t.resolvedAt) {
      timelineItems.push({
        id: 't-resolve-' + t.id,
        time: new Date(t.resolvedAt),
        type: 'ticket-resolve',
        icon: '✅',
        color: C.gn,
        title: `Ticket résolu — ${t.machine?.name}`,
        detail: t.report || 'Résolu',
      })
    }

    // Vérification
    if (t.verificationStatus === 'PASSED') {
      timelineItems.push({
        id: 't-verify-' + t.id,
        time: new Date(t.resolvedAt || t.createdAt),
        type: 'ticket-verify',
        icon: '🔍',
        color: C.gn,
        title: `Vérification capteurs PASSED — ${t.machine?.name}`,
        detail: 'Les 4 capteurs confirment la réparation',
      })
    }

    // Incohérence
    if (t.inconsistencyDetected) {
      timelineItems.push({
        id: 't-incoherence-' + t.id,
        time: new Date(t.resolvedAt || t.createdAt),
        type: 'ticket-incoherence',
        icon: '❌',
        color: C.rd,
        title: `Incohérence détectée — ${t.machine?.name}`,
        detail: 'Tech déclare résolu mais capteurs contredisent',
      })
    }

    // Réouverture
    if (t.status === 'REOPENED' && t.reopenedAt) {
      timelineItems.push({
        id: 't-reopen-' + t.id,
        time: new Date(t.reopenedAt),
        type: 'ticket-reopen',
        icon: '🔄',
        color: C.rd,
        title: `Ticket réouvert — ${t.machine?.name}`,
        detail: t.reopenReason || 'Réouvert automatiquement',
      })
    }
  })

  // Trier par date décroissante
  timelineItems.sort((a, b) => b.time.getTime() - a.time.getTime())

  // Grouper par jour
  const groupedByDay: Record<string, typeof timelineItems> = {}
  timelineItems.forEach(item => {
    const day = item.time.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    if (!groupedByDay[day]) groupedByDay[day] = []
    groupedByDay[day].push(item)
  })

  return (
    <div>
      <SectionHeader title="📜 Timeline" subtitle="Fil chronologique de toute l'activité usine"
        action={<div style={{ marginRight: 50, display: 'flex', gap: 8 }}>
          <Badge text={`${events.length} événements`} color={C.cy} />
          <Badge text={`${tickets.length} tickets`} color={C.am} />
        </div>} />

      {Object.entries(groupedByDay).map(([day, items]) => (
        <div key={day} style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.cy, textTransform: 'capitalize' }}>{day}</div>
            <div style={{ flex: 1, height: 1, background: C.b }} />
            <div style={{ fontSize: 11, color: C.td }}>{items.length} activités</div>
          </div>

          <div style={{ position: 'relative', paddingLeft: 30 }}>
            {/* Ligne verticale */}
            <div style={{ position: 'absolute', left: 10, top: 0, bottom: 0, width: 2, background: C.b }} />

            {items.map((item, idx) => (
              <div key={item.id} style={{ position: 'relative', marginBottom: 8 }}>
                {/* Point sur la ligne */}
                <div style={{ position: 'absolute', left: -24, top: 10, width: 10, height: 10, borderRadius: '50%', background: item.color, border: `2px solid ${C.bg}` }} />

                <div style={{ padding: '8px 14px', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, borderLeft: `3px solid ${item.color}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14 }}>{item.icon}</span>
                      <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{item.title}</span>
                    </div>
                    <span style={{ color: C.td, fontSize: 11, whiteSpace: 'nowrap' }}>{item.time.toLocaleTimeString()}</span>
                  </div>
                  {item.detail && <div style={{ color: C.td, fontSize: 11, marginTop: 4, marginLeft: 26 }}>{item.detail}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {timelineItems.length === 0 && <EmptyState icon="📜" text="Aucune activité enregistrée" />}
    </div>
  )
}
// ============================================
// ANALYTICS PAGE
// ============================================
