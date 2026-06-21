import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { StatCard } from '../components/ui/StatCard'
import type { Ticket } from '../types/domain'

export function MyActivityPage({ tickets, user }: { tickets: Ticket[]; user: any }) {
  if (!user) return <EmptyState icon="👤" text="Non connecté" />

  const myTickets = tickets.filter(t => t.assignedTo?.id === user.id)
  const resolved = myTickets.filter(t => ['RESOLVED', 'VERIFIED', 'CLOSED'].includes(t.status))
  const inProgress = myTickets.filter(t => ['ASSIGNED', 'IN_PROGRESS'].includes(t.status))
  const reopened = myTickets.filter(t => t.status === 'REOPENED')

  const totalRepairTime = resolved.filter(t => t.resolvedAt).reduce((sum, t) => {
    const created = new Date(t.createdAt).getTime()
    const resolvedAt = new Date(t.resolvedAt!).getTime()
    return sum + (resolvedAt - created) / 60000
  }, 0)

  const avgRepairTime = resolved.length > 0 ? Math.round(totalRepairTime / resolved.length) : 0

  return (
    <div>
      <SectionHeader title={`👤 Mon activité — ${user.name}`} subtitle={`${user.role} • ${user.zone || 'Toutes zones'}`} />

      {/* Stats perso */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
        <StatCard label="Tickets assignés" value={myTickets.length} color={C.cy} icon="🎫" />
        <StatCard label="Résolus" value={resolved.length} color={C.gn} icon="✅" />
        <StatCard label="En cours" value={inProgress.length} color={inProgress.length > 0 ? C.am : C.gn} icon="🔧" />
        <StatCard label="MTTR moyen" value={`${avgRepairTime} min`} color={avgRepairTime > 30 ? C.am : C.gn} icon="⏱️" />
      </div>

      {/* En cours */}
      {inProgress.length > 0 && (
        <Card style={{ marginBottom: 16, borderLeft: `3px solid ${C.am}` }}>
          <h3 style={{ color: C.am, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🔧 En cours ({inProgress.length})</h3>
          {inProgress.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, marginBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.machine?.name}</span>
                  <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`}</span>
                </div>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
              </div>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>{t.description}</div>
            </div>
          ))}
        </Card>
      )}

      {/* Historique */}
      <Card>
        <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📋 Historique des interventions ({resolved.length})</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {resolved.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, borderLeft: `3px solid ${t.inconsistencyDetected ? C.rd : C.gn}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.machine?.name}</span>
                  <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`}</span>
                  {t.inconsistencyDetected && <span style={{ color: C.rd, fontSize: 11, marginLeft: 8 }}>⚠️ Incohérence</span>}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                  <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
                </div>
              </div>
              {t.report && <div style={{ color: C.gn, fontSize: 12, marginTop: 6 }}>📝 {t.report}</div>}
              {t.verificationStatus && (
                <div style={{ color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontSize: 11, marginTop: 4 }}>
                  {t.verificationStatus === 'PASSED' ? '✅ Vérifié par capteurs' : '❌ Vérification échouée'}
                </div>
              )}
              <div style={{ color: C.td, fontSize: 10, marginTop: 4 }}>
                Créé: {new Date(t.createdAt).toLocaleString()}
                {t.resolvedAt && ` • Résolu: ${new Date(t.resolvedAt).toLocaleString()}`}
                {t.resolvedAt && ` • Durée: ${Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)} min`}
              </div>
            </div>
          ))}
          {resolved.length === 0 && <EmptyState icon="📋" text="Aucune intervention résolue" />}
        </div>
      </Card>

      {/* Réouvertures */}
      {reopened.length > 0 && (
        <Card style={{ marginTop: 16, borderLeft: `3px solid ${C.rd}` }}>
          <h3 style={{ color: C.rd, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🔄 Tickets réouverts ({reopened.length})</h3>
          {reopened.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, marginBottom: 6 }}>
              <span style={{ color: C.wh, fontSize: 13 }}>{t.machine?.name}</span>
              <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`} — {t.reopenReason || 'Capteurs contredisent'}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
// ============================================
// MACHINE DETAIL PAGE
// ============================================
