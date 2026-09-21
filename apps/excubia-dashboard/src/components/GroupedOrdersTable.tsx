import { useCallback, useEffect, useRef, useState } from 'react'
import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { Badge } from './ui/Badge'
import { Btn } from './ui/Btn'
import { EmptyState } from './ui/EmptyState'
import type { Ticket } from '../types/domain'

/**
 * Vue GROUPÉE PAR MACHINE des ordres de réparation.
 *
 * Composant dédié plutôt qu'une extension de `DataTable` : celui-ci sert cinq
 * écrans qui fonctionnent, et lui ajouter l'expansion de ligne leur ferait
 * porter un risque de régression pour un besoin qu'un seul a. Il reste la
 * référence visuelle — mêmes primitives, mêmes couleurs, même grille.
 *
 * Deux niveaux :
 *   1. la ligne repliée montre les AGRÉGATS, calculés côté serveur ;
 *   2. le clic déplie et va chercher les ordres de CETTE machine via
 *      l'endpoint EXISTANT (`?machineId=`) — pas de second pipeline.
 *
 * L'agrégation est de PRÉSENTATION : aucun ordre n'est fusionné ni masqué.
 * `totalOrders` renvoyé par le serveur permet de le vérifier à l'écran.
 */

const fmt = (iso: string) => new Date(iso).toLocaleString('fr-FR')

interface OrderGroup {
  machine: { id: string; name: string; zone: string | null }
  count: number
  highestPriority: string
  latestCreatedAt: string
  latestPreview: string | null
  latestErrorCode: string | null
}

interface GroupedPage {
  groups: OrderGroup[]
  page: number
  pageSize: number
  totalGroups: number
  totalOrders: number
}

const PAGE_SIZES = [10, 25, 50]
const th: React.CSSProperties = {
  textAlign: 'left', padding: '10px 12px', color: C.td, fontSize: 10,
  letterSpacing: 1, textTransform: 'uppercase', borderBottom: `1px solid ${C.b}`,
}
const td: React.CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${C.b}55` }

export function GroupedOrdersTable({
  selectedCompanyId,
  onDetail,
  refreshKey,
}: {
  selectedCompanyId: string
  onDetail: (ticket: Ticket) => void
  /** Change à chaque événement temps réel — déclenche un rechargement. */
  refreshKey: number
}) {
  const [data, setData] = useState<GroupedPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const [search, setSearch] = useState('')
  /** Terme réellement envoyé — décalé du champ par le débounce. */
  const [debounced, setDebounced] = useState('')

  const [expanded, setExpanded] = useState<string | null>(null)
  // Cache CONSERVÉ au repli : replier puis redéplier est le geste le plus
  // fréquent, et refaire l'appel à chaque fois donnerait un écran qui clignote.
  const [cache, setCache] = useState<Record<string, Ticket[]>>({})
  const [loadingRow, setLoadingRow] = useState<string | null>(null)

  // La recherche part au serveur : c'est ce qui fait remonter les MACHINES
  // dont les ordres correspondent — conséquence directe du filtre-avant-
  // groupement, pas d'un traitement particulier.
  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search); setPage(0) }, 300)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
      if (status) qs.set('status', status)
      if (priority) qs.set('priority', priority)
      if (debounced.trim()) qs.set('search', debounced.trim())
      setData(await api.get(withCompany(`/repair-orders/grouped?${qs}`, selectedCompanyId)))
      setError('')
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, status, priority, debounced, selectedCompanyId])

  useEffect(() => { void load() }, [load, refreshKey])

  // Un événement temps réel peut changer le contenu d'un groupe déplié : son
  // cache ne vaut plus rien.
  const lastRefresh = useRef(refreshKey)
  useEffect(() => {
    if (lastRefresh.current !== refreshKey) { setCache({}); lastRefresh.current = refreshKey }
  }, [refreshKey])

  const toggle = async (machineId: string) => {
    if (expanded === machineId) { setExpanded(null); return }
    setExpanded(machineId)
    if (cache[machineId]) return
    setLoadingRow(machineId)
    try {
      // L'endpoint EXISTANT, filtré par machine. `companyId` est transmis :
      // sans lui, un SUPER_ADMIN dépliait une machine hors de la société
      // sélectionnée.
      const rows = await api.get(withCompany(`/repair-orders?machineId=${machineId}`, selectedCompanyId))
      setCache(prev => ({ ...prev, [machineId]: rows }))
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setLoadingRow(null)
    }
  }

  const pageCount = data ? Math.max(1, Math.ceil(data.totalGroups / pageSize)) : 1

  return (
    <div>
      {/* Contrôles — même bandeau que DataTable, mais ils pilotent le SERVEUR. */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Machine, zone, problème, code erreur…"
          style={{
            flex: 1, minWidth: 220, padding: '9px 12px', background: C.s2,
            border: `1px solid ${C.b}`, borderRadius: 8, color: C.t, fontSize: 13, outline: 'none',
          }}
        />
        <select
          value={status} onChange={e => { setStatus(e.target.value); setPage(0) }}
          style={{ padding: '9px 10px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, color: C.t, fontSize: 12 }}
        >
          <option value="">Tous les statuts</option>
          {['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED', 'CLOSED', 'REOPENED'].map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={priority} onChange={e => { setPriority(e.target.value); setPage(0) }}
          style={{ padding: '9px 10px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, color: C.t, fontSize: 12 }}
        >
          <option value="">Toutes priorités</option>
          {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>

      {error && (
        <div style={{ background: `${C.rd}18`, border: `1px solid ${C.rd}55`, borderRadius: 8, padding: 10, color: C.rd, fontSize: 12, marginBottom: 10 }}>
          ⚠️ {error}
        </div>
      )}

      {data && data.groups.length > 0 && (
        <div style={{ color: C.td, fontSize: 11, marginBottom: 8 }}>
          {data.totalGroups} machine{data.totalGroups > 1 ? 's' : ''} •{' '}
          {/* Le total d'ORDRES est affiché à côté du total de machines : c'est
              ce qui rend visible que le groupement n'a rien absorbé. */}
          {data.totalOrders} ordre{data.totalOrders > 1 ? 's' : ''} au total
        </div>
      )}

      <div style={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 12, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...th, width: 36 }} />
              <th style={th}>Machine</th>
              <th style={th}>Ordres</th>
              <th style={th}>Priorité max</th>
              <th style={th}>Dernier problème</th>
              <th style={{ ...th, width: 160 }}>Dernière activité</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data && (
              <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: C.td }}>Chargement…</td></tr>
            )}

            {data?.groups.map(g => {
              const open = expanded === g.machine.id
              const rows = cache[g.machine.id]
              return (
                <>
                  <tr
                    key={g.machine.id}
                    onClick={() => toggle(g.machine.id)}
                    style={{ cursor: 'pointer', background: open ? `${C.cy}0c` : 'transparent' }}
                  >
                    <td style={{ ...td, color: C.cy, fontSize: 12 }}>{open ? '▾' : '▸'}</td>
                    <td style={td}>
                      <div style={{ color: C.wh, fontWeight: 600 }}>{g.machine.name}</div>
                      <div style={{ color: C.td, fontSize: 11 }}>{g.machine.zone ?? '—'}</div>
                    </td>
                    <td style={td}><Badge text={String(g.count)} color={C.cy} /></td>
                    <td style={td}>
                      <Badge text={g.highestPriority} color={priorityColor[g.highestPriority] ?? C.td} />
                    </td>
                    <td style={td}>
                      {g.latestErrorCode && <Badge text={`#${g.latestErrorCode}`} color={C.am} />}
                      <div style={{ color: C.t, fontSize: 12, marginTop: 3, maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {g.latestPreview || '—'}
                      </div>
                    </td>
                    <td style={{ ...td, color: C.td, fontSize: 12 }}>{fmt(g.latestCreatedAt)}</td>
                  </tr>

                  {open && (
                    <tr key={`${g.machine.id}-x`}>
                      <td colSpan={6} style={{ padding: 0, background: C.s2 }}>
                        {loadingRow === g.machine.id && (
                          <div style={{ padding: 14, color: C.td, fontSize: 12 }}>⏳ Chargement des ordres…</div>
                        )}
                        {rows?.length === 0 && (
                          // Ne devrait pas arriver : le groupe existe parce
                          // qu'il a au moins un ordre. Si ça arrive, c'est une
                          // désynchronisation — on le dit plutôt que d'afficher
                          // un vide muet.
                          <div style={{ padding: 14, color: C.am, fontSize: 12 }}>
                            Aucun ordre trouvé — la liste a peut-être changé, actualisez.
                          </div>
                        )}
                        {rows && rows.length > 0 && (
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <tbody>
                              {rows.map(t => (
                                <tr key={t.id}>
                                  <td style={{ ...td, width: 36 }} />
                                  <td style={{ ...td, width: 130 }}>
                                    <Badge text={t.priority} color={priorityColor[t.priority] ?? C.td} />
                                  </td>
                                  <td style={{ ...td, width: 140 }}>
                                    <Badge text={t.status} color={ticketStatusColor[t.status] ?? C.td} />
                                  </td>
                                  <td style={td}>
                                    {t.errorCode && <Badge text={`#${t.errorCode}`} color={C.am} />}
                                    <div style={{ color: C.t, fontSize: 12, marginTop: 3 }}>{t.description || '—'}</div>
                                  </td>
                                  <td style={{ ...td, width: 150, color: C.td, fontSize: 12 }}>
                                    {t.assignedTo?.name ?? '—'}
                                  </td>
                                  <td style={{ ...td, width: 160, color: C.td, fontSize: 12 }}>{fmt(t.createdAt)}</td>
                                  <td style={{ ...td, width: 120, textAlign: 'right' }}>
                                    {/* Même action que la vue plate — la modale
                                        de détail porte tout le flux d'intervention. */}
                                    <Btn size="sm" variant="ghost" onClick={() => onDetail(t)}>⚙️ Détail</Btn>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </>
              )
            })}
          </tbody>
        </table>

        {data && data.groups.length === 0 && !loading && (
          <EmptyState icon="🎫" text="Aucun ordre de réparation ne correspond." />
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, gap: 10, flexWrap: 'wrap' }}>
        <select
          value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
          style={{ padding: '7px 10px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, color: C.t, fontSize: 12 }}
        >
          {PAGE_SIZES.map(n => <option key={n} value={n}>{n} machines / page</option>)}
        </select>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Btn size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(p => p - 1)}>‹</Btn>
          <span style={{ color: C.td, fontSize: 12 }}>{page + 1} / {pageCount}</span>
          <Btn size="sm" variant="ghost" disabled={page + 1 >= pageCount} onClick={() => setPage(p => p + 1)}>›</Btn>
        </div>
      </div>
    </div>
  )
}
