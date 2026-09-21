import { useState } from 'react'
import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { SectionHeader } from '../components/ui/SectionHeader'
import { DataTable, type Column } from '../components/ui/DataTable'
import { GroupedOrdersTable } from '../components/GroupedOrdersTable'
import { TicketDetailModal } from '../components/TicketDetailModal'
import type { Ticket } from '../types/domain'

const fmt = (iso: string) => new Date(iso).toLocaleString('fr-FR')

/**
 * Ordres de réparation, en table paginée.
 *
 * « Config » ouvre la vue détail EXISTANTE, inchangée : elle porte tout le
 * flux d'intervention (assignation, rapport, vérification, feedback). La
 * refondre ici n'apporterait rien et risquerait de casser un parcours éprouvé.
 */
export function TicketsTablePage({
  tickets,
  selectedCompanyId = '',
  liveKey = 0,
}: {
  tickets: Ticket[]
  selectedCompanyId?: string
  /** Incrémenté à chaque événement temps réel — voir App.tsx. */
  liveKey?: number
}) {
  const [detail, setDetail] = useState<Ticket | null>(null)
  // Vue groupée par défaut : une machine qui enchaîne les épisodes noyait la
  // liste. La vue plate reste à un clic — elle garde toute sa valeur quand on
  // cherche un ordre précis plutôt qu'un état de parc.
  const [mode, setMode] = useState<'grouped' | 'flat'>('grouped')

  const columns: Column<Ticket>[] = [
    {
      key: 'machine', label: 'MACHINE', sortValue: t => t.machine?.name ?? '',
      render: t => (
        <div>
          <div style={{ color: C.wh, fontWeight: 600 }}>{t.machine?.name ?? '—'}</div>
          <div style={{ color: C.td, fontSize: 11 }}>{t.machine?.zone ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'error', label: 'PROBLÈME', sortValue: t => t.errorCode ?? '',
      render: t => (
        <div>
          {t.errorCode && <Badge text={`#${t.errorCode}`} color={C.am} />}
          <div style={{ color: C.t, fontSize: 12, marginTop: 3, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t.description || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'priority', label: 'PRIORITÉ', sortValue: t => t.priority,
      render: t => <Badge text={t.priority} color={priorityColor[t.priority] ?? C.td} />,
    },
    {
      key: 'status', label: 'STATUT', sortValue: t => t.status,
      render: t => <Badge text={t.status} color={ticketStatusColor[t.status] ?? C.td} />,
    },
    {
      key: 'assignedTo', label: 'ASSIGNÉ À', sortValue: t => t.assignedTo?.name ?? '',
      render: t => t.assignedTo?.name ?? <span style={{ color: C.td }}>—</span>,
    },
    {
      key: 'createdAt', label: 'CRÉÉ LE', sortValue: t => t.createdAt,
      render: t => <span style={{ color: C.td, fontSize: 12 }}>{fmt(t.createdAt)}</span>,
    },
  ]

  const open = tickets.filter(t => !['CLOSED', 'VERIFIED'].includes(t.status)).length

  return (
    <div>
      <SectionHeader
        title="🎫 Ordres de réparation"
        subtitle={`${tickets.length} au total • ${open} en cours`}
        action={
          <div style={{ display: 'flex', gap: 6 }}>
            {([['grouped', '🗂️ Vue groupée'], ['flat', '📋 Vue liste']] as const).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                style={{
                  padding: '7px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  background: mode === m ? `${C.cy}22` : C.s2,
                  border: `1px solid ${mode === m ? C.cy : C.b}`,
                  color: mode === m ? C.cy : C.t,
                }}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {mode === 'grouped' ? (
        <GroupedOrdersTable
          selectedCompanyId={selectedCompanyId}
          onDetail={setDetail}
          refreshKey={liveKey}
        />
      ) : (
      <DataTable
        rows={tickets}
        columns={columns}
        rowKey={t => t.id}
        onConfig={setDetail}
        configLabel="⚙️ Détail"
        searchValues={t => [
          t.machine?.name ?? '', t.machine?.zone ?? '', t.errorCode ?? '',
          t.description ?? '', t.status, t.priority, t.assignedTo?.name ?? '',
        ]}
        emptyIcon="🎫"
        emptyText="Aucun ordre de réparation."
      />
      )}

      {detail && <TicketDetailModal ticket={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
