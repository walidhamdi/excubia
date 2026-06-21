import { useState } from 'react'
import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { TicketDetailModal } from '../components/TicketDetailModal'
import type { Ticket } from '../types/domain'

export function TicketsViewPage({ tickets }: { tickets: Ticket[] }) {
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [priorityFilter, setPriorityFilter] = useState('ALL')
  const [zoneFilter, setZoneFilter] = useState('ALL')
  const [searchText, setSearchText] = useState('')
  const [selectedTicketDetail, setSelectedTicketDetail] = useState<Ticket | null>(null)

  const zones = [...new Set(tickets.map(t => t.machine?.zone).filter(Boolean))].sort()

  const filtered = tickets.filter(t => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false
    if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false
    if (zoneFilter !== 'ALL' && t.machine?.zone !== zoneFilter) return false
    if (searchText) {
      const search = searchText.toLowerCase()
      const matches = (t.errorCode || '').toLowerCase().includes(search)
        || (t.description || '').toLowerCase().includes(search)
        || (t.machine?.name || '').toLowerCase().includes(search)
        || (t.report || '').toLowerCase().includes(search)
      if (!matches) return false
    }
    return true
  })

  return (
    <div>
      <SectionHeader title="🎫 Tickets" subtitle={`${filtered.length} sur ${tickets.length} tickets`} />

      <div style={{ marginBottom: 14 }}>
        <input value={searchText} onChange={e => setSearchText(e.target.value)}
          placeholder="🔍 Rechercher par code erreur, description, machine..."
          style={{ width: '100%', padding: '10px 14px', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 10, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }} />
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>STATUT</div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {['ALL', 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED', 'CLOSED', 'REOPENED'].map(s => (
              <Btn key={s} onClick={() => setStatusFilter(s)} color={s === 'ALL' ? C.cy : ticketStatusColor[s] || C.td}
                variant={statusFilter === s ? 'filled' : 'outline'} size="sm">
                {s === 'ALL' ? 'Tous' : s} ({s === 'ALL' ? tickets.length : tickets.filter(t => t.status === s).length})
              </Btn>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PRIORITÉ</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {['ALL', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(p => (
              <Btn key={p} onClick={() => setPriorityFilter(p)} color={p === 'ALL' ? C.cy : priorityColor[p] || C.td}
                variant={priorityFilter === p ? 'filled' : 'outline'} size="sm">
                {p === 'ALL' ? 'Toutes' : p}
              </Btn>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>ZONE</div>
          <div style={{ display: 'flex', gap: 4 }}>
            <Btn onClick={() => setZoneFilter('ALL')} variant={zoneFilter === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes</Btn>
            {zones.map(z => (
              <Btn key={z} onClick={() => setZoneFilter(z)} variant={zoneFilter === z ? 'filled' : 'outline'} size="sm">📍 {z}</Btn>
            ))}
          </div>
        </div>

        {(statusFilter !== 'ALL' || priorityFilter !== 'ALL' || zoneFilter !== 'ALL' || searchText) && (
          <Btn onClick={() => { setStatusFilter('ALL'); setPriorityFilter('ALL'); setZoneFilter('ALL'); setSearchText('') }} color={C.rd} variant="ghost" size="sm">✕ Reset filtres</Btn>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filtered.map(t => (
          <Card key={t.id} onClick={() => setSelectedTicketDetail(t)} style={{ cursor: 'pointer', borderLeft: `3px solid ${ticketStatusColor[t.status] || C.td}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: C.wh, fontSize: 14 }}>{t.machine?.name}</span>
                  <span style={{ color: C.td, fontSize: 11 }}>📍 {t.machine?.zone}</span>
                  {t.inconsistencyDetected && <Badge text="⚠️ Incohérence" color={C.rd} />}
                </div>
                <div style={{ fontSize: 13, color: C.td, marginTop: 6 }}>
                  {t.errorCode && <span style={{ color: C.rd, marginRight: 8, fontWeight: 600 }}>#{t.errorCode}</span>}
                  {t.description}
                </div>
                {t.report && <div style={{ fontSize: 12, color: C.gn, marginTop: 6, padding: '4px 8px', background: C.gn + '10', borderRadius: 6 }}>📝 {t.report}</div>}
                {t.verificationStatus && (
                  <div style={{ fontSize: 11, marginTop: 6, color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontWeight: 600 }}>
                    {t.verificationStatus === 'PASSED' ? '✅ Vérifié par capteurs' : '❌ Vérification échouée'}
                  </div>
                )}
                <div style={{ fontSize: 11, color: C.td, marginTop: 6, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Créé: {new Date(t.createdAt).toLocaleString()}</span>
                  {t.resolvedAt && <span>Résolu: {new Date(t.resolvedAt).toLocaleString()}</span>}
                  {t.resolvedAt && <span>Durée: {Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)} min</span>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginLeft: 12 }}>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="🎫" text={searchText ? `Aucun ticket trouvé pour "${searchText}"` : "Aucun ticket avec ces filtres"} />}
      </div>

      {selectedTicketDetail && (
        <TicketDetailModal ticket={selectedTicketDetail} onClose={() => setSelectedTicketDetail(null)} />
      )}
    </div>
  )
}
