import { useEffect, useState } from 'react'
import { C, statusColor, statusLabel, sensorIcon } from '../constants/colors'
import { Badge } from './ui/Badge'
import { Btn } from './ui/Btn'
import { Card } from './ui/Card'
import { Input } from './ui/Input'
import { Select } from './ui/Select'
import { Divider } from './ui/Divider'
import { MachineFaultHistory } from './MachineFaultHistory'
import { StubNotice } from './ui/StubNotice'
import { api, apiErrorMessage } from '../services/apiClient'
import type { Jetson, Machine, Ticket, User, Zone } from '../types/domain'
import { displayState } from '../types/domain'

type Props = {
  machine: Machine
  zoneList: Zone[]
  staff: User[]
  /** Ordres de réparation de CETTE machine — filtrés par l'appelant. */
  tickets: Ticket[]
  canManage: boolean
  onRefresh: () => void
}

const STOP_TYPES = [
  'SHIFT_CHANGE', 'BREAK', 'PREVENTIVE', 'PRODUCTION_CHANGE',
  'CALIBRATION', 'WEEKEND', 'CUSTOM',
]

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR') : '—'

const timeAgo = (iso: string | null | undefined): string => {
  if (!iso) return 'jamais'
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `il y a ${s}s`
  if (s < 3600) return `il y a ${Math.floor(s / 60)}min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)}h`
  return `il y a ${Math.floor(s / 86400)}j`
}

/** Durée de fonctionnement continue, telle que le boîtier la rapporte. */
const uptime = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}min`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}min`
  return `${Math.floor(seconds / 86400)}j ${Math.floor((seconds % 86400) / 3600)}h`
}

const ALERT_STATES = ['ERROR', 'RED', 'OVERCURRENT', 'ANOMALY']
const WARN_STATES = ['WARNING', 'ORANGE']
const stateColor = (state: string) =>
  ALERT_STATES.includes(state) ? C.rd : WARN_STATES.includes(state) ? C.am : C.gn

/**
 * Panneau de configuration d'une machine, en huit onglets.
 *
 * Chaque onglet charge SES données à l'ouverture plutôt qu'un chargement
 * global : on n'interroge pas la timeline ni les arrêts planifiés de
 * quelqu'un qui vient seulement rattacher un boîtier.
 *
 * Événements et Timeline vivent ici, et non dans une page globale : « qu'est-ce
 * qui s'est passé ? » est une question qu'on pose d'une machine. Un flux de
 * toute l'usine oblige à retrouver soi-même les lignes qui la concernent.
 */
export function MachineConfigPanel({ machine, zoneList, staff, tickets, canManage, onRefresh }: Props) {
  const [error, setError] = useState('')

  const fail = (e: unknown) => setError(apiErrorMessage(e))

  // ---- Zone --------------------------------------------------------------
  const zonesForMachine = zoneList.filter(z => !machine.companyId || z.companyId === machine.companyId)
  const setZone = async (zoneId: string) => {
    setError('')
    try {
      await api.put(`/machines/${machine.id}/zone`, { zoneId: zoneId || null })
      onRefresh()
    } catch (e) { fail(e) }
  }

  // ---- Boîtier -----------------------------------------------------------
  const [available, setAvailable] = useState<Jetson[]>([])
  // Santé du boîtier lié. Le serveur répond aussi quand il n'y a rien à
  // dire — `{ online: false, reason: 'no_jetson_bound' | 'no_heartbeat' }` —
  // et c'est cette raison qu'on affiche : « pas de boîtier » et « boîtier
  // muet » sont deux situations différentes, une seule est une panne.
  const [health, setHealth] = useState<any>(null)
  // Toutes les sections sont visibles d'emblée : leurs données se chargent
  // donc ensemble, en parallèle. C'est le prix des sections empilées — cinq
  // requêtes à l'ouverture au lieu d'une par onglet consulté. En échange,
  // plus rien ne se charge au moment où l'on clique, et l'écran est complet
  // dès qu'il s'affiche.
  useEffect(() => {
    api.get('/jetsons/available').then(setAvailable).catch(() => setAvailable([]))
    api.get(`/machines/${machine.id}/heartbeat`).then(setHealth).catch(() => setHealth(null))
  }, [machine.id, machine.jetson?.id])

  const bindJetson = async (jetsonId: string) => {
    setError('')
    try {
      await api.post(`/jetsons/${jetsonId}/bind`, { machineId: machine.id })
      onRefresh()
    } catch (e) { fail(e) }
  }
  const unbindJetson = async () => {
    if (!machine.jetson) return
    setError('')
    try {
      await api.post(`/jetsons/${machine.jetson.id}/unbind`, {})
      onRefresh()
    } catch (e) { fail(e) }
  }

  // ---- Arrêts planifiés --------------------------------------------------
  const [stops, setStops] = useState<any[]>([])
  const [stopForm, setStopForm] = useState({ type: 'PREVENTIVE', description: '', startAt: '', endAt: '' })
  const loadStops = () => api.get(`/machines/${machine.id}/planned-stops`).then(setStops).catch(() => setStops([]))
  useEffect(() => { loadStops() }, [machine.id])

  const addStop = async () => {
    setError('')
    try {
      await api.post(`/machines/${machine.id}/planned-stops`, stopForm)
      setStopForm({ type: 'PREVENTIVE', description: '', startAt: '', endAt: '' })
      loadStops()
    } catch (e) { fail(e) }
  }
  const removeStop = async (id: string) => {
    setError('')
    try { await api.del(`/machines/${machine.id}/planned-stops/${id}`); loadStops() } catch (e) { fail(e) }
  }

  // ---- Événements --------------------------------------------------------
  // `/machines/:id/timeline` renvoie les événements de CETTE machine, paginés
  // côté serveur : c'est la source des deux onglets ci-dessous.
  const [events, setEvents] = useState<{ items: any[]; total: number; skip: number; take: number } | null>(null)
  const [sensorFilter, setSensorFilter] = useState('ALL')
  const loadEvents = (skip: number) =>
    api.get(`/machines/${machine.id}/timeline?skip=${skip}&take=25`).then(setEvents).catch(() => setEvents(null))
  useEffect(() => { setSensorFilter('ALL'); loadEvents(0) }, [machine.id])

  // ---- Timeline ----------------------------------------------------------
  // Le fil mêle événements capteurs et jalons d'ordres de réparation. Les
  // événements viennent du serveur (100 max — la borne est affichée plutôt
  // que subie), les ordres sont déjà en mémoire côté page.
  const TIMELINE_EVENT_LIMIT = 100
  const [timelineEvents, setTimelineEvents] = useState<any[] | null>(null)
  const [timelineTotal, setTimelineTotal] = useState(0)
  useEffect(() => {
    setTimelineEvents(null)
    api.get(`/machines/${machine.id}/timeline?skip=0&take=${TIMELINE_EVENT_LIMIT}`)
      .then(r => { setTimelineEvents(r.items); setTimelineTotal(r.total) })
      .catch(() => { setTimelineEvents([]); setTimelineTotal(0) })
  }, [machine.id])

  const timelineDays = (() => {
    if (!timelineEvents) return null
    type Item = { id: string; time: Date; icon: string; color: string; title: string; detail: string }
    const items: Item[] = []

    timelineEvents.forEach(e => {
      items.push({
        id: 'e-' + e.id,
        time: new Date(e.createdAt),
        icon: ALERT_STATES.includes(e.state) ? '🔴' : WARN_STATES.includes(e.state) ? '⚠️' : '🟢',
        color: stateColor(e.state),
        title: `${sensorIcon[e.sensorType] ?? '📡'} ${e.sensorType} — ${e.state}`,
        detail: JSON.stringify(e.data ?? {}).slice(0, 80),
      })
    })

    tickets.forEach(t => {
      items.push({
        id: 't-create-' + t.id, time: new Date(t.createdAt), icon: '🎫', color: C.am,
        title: 'Ordre de réparation créé',
        detail: `${t.errorCode ? '#' + t.errorCode + ' ' : ''}${t.description ?? ''} · ${t.priority}`,
      })
      if (t.resolvedAt) items.push({
        id: 't-resolve-' + t.id, time: new Date(t.resolvedAt), icon: '✅', color: C.gn,
        title: 'Ordre résolu', detail: t.report ?? 'Résolu',
      })
      if (t.verificationStatus === 'PASSED') items.push({
        id: 't-verify-' + t.id, time: new Date(t.resolvedAt ?? t.createdAt), icon: '🔍', color: C.gn,
        title: 'Vérification capteurs PASSED', detail: 'Les capteurs confirment la réparation',
      })
      if (t.inconsistencyDetected) items.push({
        id: 't-inco-' + t.id, time: new Date(t.resolvedAt ?? t.createdAt), icon: '❌', color: C.rd,
        title: 'Incohérence détectée', detail: 'Résolu déclaré, mais les capteurs contredisent',
      })
      if (t.status === 'REOPENED' && t.reopenedAt) items.push({
        id: 't-reopen-' + t.id, time: new Date(t.reopenedAt), icon: '🔄', color: C.rd,
        title: 'Ordre réouvert', detail: t.reopenReason ?? 'Réouvert automatiquement',
      })
    })

    items.sort((a, b) => b.time.getTime() - a.time.getTime())
    const byDay: Record<string, Item[]> = {}
    items.forEach(i => {
      const day = i.time.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
      ;(byDay[day] ??= []).push(i)
    })
    return Object.entries(byDay)
  })()

  // ---- Techniciens -------------------------------------------------------
  const technicians = staff.filter(
    u => u.role === 'TECHNICIAN' && (!machine.companyId || !u.companyId || u.companyId === machine.companyId),
  )
  const assigned = new Set((machine.technicians ?? []).map(t => t.technician.id))
  const toggleTech = async (userId: string, isAssigned: boolean) => {
    setError('')
    try {
      if (isAssigned) await api.del(`/machines/${machine.id}/technicians/${userId}`)
      else await api.post(`/machines/${machine.id}/technicians/${userId}`)
      onRefresh()
    } catch (e) { fail(e) }
  }

  // ---- Analytics (conversationnel) ---------------------------------------
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState<{ role: 'user' | 'system'; text: string }[]>([])
  const ask = async () => {
    const q = question.trim()
    if (!q) return
    setQuestion('')
    setChat(c => [...c, { role: 'user', text: q }])
    try {
      const res = await api.post(`/machines/${machine.id}/analytics/query`, { question: q })
      // Le serveur répond `answered: false` tant qu'aucun moteur n'est branché.
      // On affiche SA réponse telle quelle — surtout pas une analyse inventée.
      setChat(c => [...c, {
        role: 'system',
        text: res.answered
          ? String(res.answer)
          : `${res.detail}\n\nContexte factuel : ${res.context.eventsCount} événement(s), ${res.context.openRepairOrders} ordre(s) ouvert(s).`,
      }])
    } catch (e) {
      setChat(c => [...c, { role: 'system', text: apiErrorMessage(e) }])
    }
  }

  return (
    <div>
      {error && (
        <div style={{ color: C.rd, fontSize: 12, marginBottom: 12 }}>⚠️ {error}</div>
      )}

      {/* En-tête machine — en HAUT : avec des sections empilées, un bandeau de
          statut en pied de page ne se voit qu'après avoir tout déroulé. */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', paddingBottom: 12, borderBottom: `1px solid ${C.b}` }}>
        <Badge text={statusLabel[displayState(machine)] ?? displayState(machine)} color={statusColor[displayState(machine)] ?? C.td} />
        <span style={{ fontSize: 11, color: C.td }}>
          {machine.brand || '—'} · {machine.type || '—'}
        </span>
        <span style={{ fontSize: 11, color: C.td, display: 'flex', alignItems: 'center', gap: 6 }}>
          matricule <code style={{ color: C.t, wordBreak: 'break-all' }}>{machine.matricule}</code>
        </span>
      </div>

      <Divider title="📍 ZONE" hint="La zone décide quelles règles d'escalade s'appliquent à cette machine." />
        <div>
            <Select
              label="Zone de la machine"
              value={machine.zoneId ?? ''}
              onChange={setZone}
              options={[
                { value: '', label: '— Non assignée —' },
                ...zonesForMachine.map(z => ({ value: z.id, label: `📍 ${z.name}` })),
              ]}
            />
            <div style={{ fontSize: 11, color: C.td, marginTop: -8 }}>
              Seules les zones de la société de cette machine sont proposées — le serveur refuse
              les autres. Le libellé texte est resynchronisé automatiquement : l'escalade et les
              analytics s'appuient encore dessus.
            </div>
        </div>

      <Divider title="📡 BOÎTIER" hint="Le boîtier edge qui la surveille, et ce qu'il rapporte de lui-même." />
        <div>
            {machine.jetson ? (
              <Card style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ color: C.wh, fontWeight: 600 }}>
                      📡 {machine.jetson.label ?? 'Boîtier'}
                    </div>
                    <div style={{ fontSize: 12, color: C.td, marginTop: 4 }}>
                      IP : {machine.jetson.lastKnownIp ?? '—'}
                    </div>
                    <div style={{ fontSize: 10, color: C.td, marginTop: 4 }}>
                      matricule <code style={{ color: C.t }}>{machine.jetson.matricule}</code>
                    </div>
                  </div>
                  {canManage && (
                    <Btn onClick={unbindJetson} color={C.am} variant="outline" size="sm">Détacher</Btn>
                  )}
                </div>

                {/* ---- Heartbeat : ce que le boîtier rapporte de lui-même ---- */}
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.b}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ fontSize: 11, color: C.cy, fontWeight: 700, letterSpacing: 0.4 }}>SIGNAL DE VIE</span>
                    <Badge
                      text={health?.online ? '🟢 EN LIGNE' : '⚫ HORS LIGNE'}
                      color={health?.online ? C.gn : C.td}
                    />
                    <span style={{ fontSize: 11, color: C.td }}>
                      {timeAgo(health?.lastSeenAt ?? machine.jetson.lastHeartbeatAt ?? machine.jetson.lastSeenAt)}
                    </span>
                  </div>

                  {/* Le serveur dit POURQUOI il n'a rien : un boîtier jamais
                      entendu et un boîtier devenu muet ne s'interprètent pas
                      pareil, et inventer « 0 % CPU » les confondrait. */}
                  {health?.reason === 'no_heartbeat' && (
                    <div style={{ color: C.am, fontSize: 12 }}>
                      Ce boîtier n'a encore jamais émis de heartbeat. Rien à afficher — ce n'est pas
                      une mesure à zéro, c'est une absence de mesure.
                    </div>
                  )}
                  {!health && (
                    <div style={{ color: C.td, fontSize: 12 }}>Chargement du heartbeat…</div>
                  )}

                  {health && health.reason === undefined && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                      {[
                        { label: 'FONCTIONNEMENT', value: uptime(health.uptimeSeconds ?? 0), color: C.cy },
                        {
                          label: 'TEMP. CPU',
                          value: health.cpuTempC != null ? `${health.cpuTempC.toFixed(1)} °C` : '—',
                          color: health.cpuTempC != null && health.cpuTempC > 80 ? C.rd : C.gn,
                        },
                        {
                          label: 'CPU',
                          value: health.cpuPercent != null ? `${Math.round(health.cpuPercent)} %` : '—',
                          color: C.pu,
                        },
                        {
                          label: 'MÉMOIRE',
                          value: health.memoryPercent != null ? `${Math.round(health.memoryPercent)} %` : '—',
                          color: C.am,
                        },
                        { label: 'CAMÉRAS', value: String(health.camerasConfigured ?? 0), color: C.cy },
                        { label: 'OCR', value: health.ocrActive ? 'actif' : 'inactif', color: health.ocrActive ? C.gn : C.td },
                      ].map(cell => (
                        <div key={cell.label} style={{ background: C.s2, borderRadius: 8, padding: '8px 10px', borderTop: `2px solid ${cell.color}` }}>
                          <div style={{ color: C.td, fontSize: 9, fontWeight: 700, letterSpacing: 0.3 }}>{cell.label}</div>
                          <div style={{ color: cell.color, fontSize: 15, fontWeight: 700, marginTop: 2 }}>{cell.value}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            ) : (
              <div style={{ color: C.td, fontSize: 13, marginBottom: 12 }}>
                Aucun boîtier n'est affecté à cette machine.
              </div>
            )}

            {canManage && !machine.jetson && (
              <div>
                <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>
                  Boîtiers disponibles dans cette société
                </div>
                {available.length === 0 && (
                  <div style={{ color: C.td, fontSize: 12 }}>
                    Aucun boîtier disponible — allouez-en un depuis la page Flotte.
                  </div>
                )}
                {available.map(j => (
                  <div key={j.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.s2, borderRadius: 8, padding: '8px 12px', marginBottom: 6 }}>
                    <div>
                      <span style={{ color: C.wh, fontSize: 13 }}>{j.label ?? j.matricule.slice(0, 8)}</span>
                      <span style={{ color: C.td, fontSize: 11, marginLeft: 8 }}>
                        {j.online ? '🟢 en ligne' : '⚫ hors ligne'}
                      </span>
                    </div>
                    <Btn onClick={() => bindJetson(j.id)} color={C.gn} variant="outline" size="sm">Affecter</Btn>
                  </div>
                ))}
              </div>
            )}
        </div>

      <Divider title="📡 ÉVÉNEMENTS" hint="Mesures brutes remontées par le boîtier, page par page." />
        {(() => {
          const items = events?.items ?? []
          // Le filtre porte sur la PAGE affichée, pas sur l'ensemble : le
          // serveur ne filtre pas par capteur. Le compteur le dit, pour qu'on
          // ne lise pas « 3 » comme « 3 en tout ».
          const shown = sensorFilter === 'ALL' ? items : items.filter(e => e.sensorType === sensorFilter)
          const types = ['ALL', ...new Set(items.map(e => e.sensorType as string))]
          return (
            <div>
              <div style={{ fontSize: 11, color: C.td, marginBottom: 10 }}>
                Mesures brutes remontées par le boîtier de <b style={{ color: C.t }}>{machine.name}</b>.
              </div>

              {!events && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}
              {events && events.total === 0 && (
                <div style={{ color: C.td, fontSize: 13 }}>Aucun événement enregistré pour cette machine.</div>
              )}

              {events && events.total > 0 && (
                <>
                  {types.length > 2 && (
                    <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
                      {types.map(s => (
                        <Btn key={s} onClick={() => setSensorFilter(s)} variant={sensorFilter === s ? 'filled' : 'outline'} size="sm">
                          {s === 'ALL' ? '📡 Tous' : `${sensorIcon[s] ?? '📡'} ${s}`}
                        </Btn>
                      ))}
                    </div>
                  )}

                  {/* Zone bornée : 25 lignes empilées feraient de la modale un
                      long rouleau où les sections suivantes deviennent
                      inatteignables. La pagination reste dessous. */}
                  <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                  {shown.map(e => (
                    <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', background: C.s2, borderRadius: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 18 }}>{sensorIcon[e.sensorType] ?? '📡'}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <Badge text={e.sensorType} color={C.cy} />
                          <span style={{ color: stateColor(e.state), fontSize: 12, fontWeight: 600 }}>{e.state}</span>
                        </div>
                        <div style={{ fontSize: 11, color: C.td, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {JSON.stringify(e.data ?? {})}
                        </div>
                      </div>
                      <span style={{ fontSize: 11, color: C.td, whiteSpace: 'nowrap' }}>{fmt(e.createdAt)}</span>
                    </div>
                  ))}
                  </div>
                  {shown.length === 0 && (
                    <div style={{ color: C.td, fontSize: 12 }}>Aucun événement de ce capteur sur cette page.</div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                    <Btn onClick={() => loadEvents(Math.max(0, events.skip - events.take))} color={C.td} variant="outline" size="sm" disabled={events.skip === 0}>‹</Btn>
                    <span style={{ color: C.td, fontSize: 12 }}>
                      {events.skip + 1}–{Math.min(events.skip + events.take, events.total)} sur {events.total}
                      {sensorFilter !== 'ALL' && ` · ${shown.length} affiché(s) après filtre`}
                    </span>
                    <Btn onClick={() => loadEvents(events.skip + events.take)} color={C.td} variant="outline" size="sm" disabled={events.skip + events.take >= events.total}>›</Btn>
                  </div>
                </>
              )}
            </div>
          )
        })()}

      {/*
        AVANT la timeline, et c'est délibéré : l'historique de PANNES est ce
        qu'on vient lire quand on arrive devant la machine. La timeline liste
        les relevés — utile pour enquêter, illisible pour se situer.
      */}
      <Divider
        title="🔧 HISTORIQUE DES PANNES"
        hint="Ce qui s'est cassé, qui l'a réparé, comment, et avec quels enregistrements. Cliquez une ligne pour voir le rapport et les pièces jointes."
      />
      <MachineFaultHistory machineId={machine.id} />

      <Divider title="📜 TIMELINE" hint="Capteurs et ordres de réparation mêlés, du plus récent au plus ancien." />
        <div>
            <div style={{ fontSize: 11, color: C.td, marginBottom: 14 }}>
              Fil chronologique de <b style={{ color: C.t }}>{machine.name}</b> — capteurs et ordres de
              réparation mêlés, du plus récent au plus ancien.
            </div>

            {!timelineEvents && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}
            {timelineDays && timelineDays.length === 0 && (
              <div style={{ color: C.td, fontSize: 13 }}>Aucune activité enregistrée pour cette machine.</div>
            )}

            <div style={{ maxHeight: 340, overflowY: 'auto', paddingRight: 4 }}>
            {timelineDays?.map(([day, items]) => (
              <div key={day} style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: C.cy, textTransform: 'capitalize' }}>{day}</span>
                  <span style={{ flex: 1, height: 1, background: C.b }} />
                  <span style={{ fontSize: 11, color: C.td }}>{items.length} activité(s)</span>
                </div>
                <div style={{ position: 'relative', paddingLeft: 26 }}>
                  <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, width: 2, background: C.b }} />
                  {items.map(item => (
                    <div key={item.id} style={{ position: 'relative', marginBottom: 6 }}>
                      <div style={{ position: 'absolute', left: -23, top: 11, width: 9, height: 9, borderRadius: '50%', background: item.color, border: `2px solid ${C.bg}` }} />
                      <div style={{ padding: '7px 12px', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, borderLeft: `3px solid ${item.color}` }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>
                            {item.icon} {item.title}
                          </span>
                          <span style={{ color: C.td, fontSize: 10, whiteSpace: 'nowrap' }}>
                            {item.time.toLocaleTimeString('fr-FR')}
                          </span>
                        </div>
                        {item.detail && (
                          <div style={{ color: C.td, fontSize: 10, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            </div>
            {/* Borne assumée et dite : un fil qui s'arrête sans le signaler
                se lit comme un historique complet. */}
            {timelineTotal > TIMELINE_EVENT_LIMIT && (
              <div style={{ color: C.am, fontSize: 11, marginTop: 4 }}>
                Les {TIMELINE_EVENT_LIMIT} événements les plus récents sur {timelineTotal} sont affichés.
                L'onglet Événements les parcourt tous, page par page.
              </div>
            )}
        </div>

      <Divider title="📅 ARRÊTS PLANIFIÉS" hint="Une fenêtre déclarée ici n'émet pas de fausse alerte." />
        <div>
            {canManage && (
              <Card style={{ marginBottom: 14 }}>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
                  <Select label="Type" value={stopForm.type} onChange={v => setStopForm({ ...stopForm, type: v })}
                    options={STOP_TYPES.map(t => ({ value: t, label: t }))} />
                  <Input label="Description" value={stopForm.description} onChange={v => setStopForm({ ...stopForm, description: v })} placeholder="Maintenance préventive" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
                  <Input label="Début" type="datetime-local" value={stopForm.startAt} onChange={v => setStopForm({ ...stopForm, startAt: v })} />
                  <Input label="Fin" type="datetime-local" value={stopForm.endAt} onChange={v => setStopForm({ ...stopForm, endAt: v })} />
                </div>
                <Btn onClick={addStop} color={C.gn} disabled={!stopForm.startAt || !stopForm.endAt}>+ Planifier</Btn>
              </Card>
            )}
            {stops.length === 0 && <div style={{ color: C.td, fontSize: 13 }}>Aucun arrêt planifié.</div>}
            <div style={{ maxHeight: 240, overflowY: 'auto', paddingRight: 4 }}>
            {stops.map(s => (
              <Card key={s.id} style={{ marginBottom: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <Badge text={s.type} color={C.pu} />
                    <span style={{ color: C.t, fontSize: 13, marginLeft: 8 }}>{s.description || '—'}</span>
                    <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>
                      {fmt(s.startAt)} → {fmt(s.endAt)}
                    </div>
                  </div>
                  {canManage && <Btn onClick={() => removeStop(s.id)} color={C.rd} variant="ghost" size="sm">✕</Btn>}
                </div>
              </Card>
            ))}
            </div>
        </div>

      <Divider title="👥 TECHNICIENS" hint="Qui intervient sur cette machine. Un technicien ne voit que les siennes." />
        <div>
            {technicians.length === 0 && (
              <div style={{ color: C.td, fontSize: 13 }}>
                Aucun technicien dans cette société — créez-en un depuis la page Personnel.
              </div>
            )}
            <div style={{ maxHeight: 260, overflowY: 'auto', paddingRight: 4 }}>
            {technicians.map(u => {
              const on = assigned.has(u.id)
              return (
                <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.s2, borderRadius: 8, padding: '8px 12px', marginBottom: 6 }}>
                  <div>
                    <span style={{ color: C.wh, fontSize: 13 }}>{u.name}</span>
                    <span style={{ color: C.td, fontSize: 11, marginLeft: 8 }}>{u.email}</span>
                  </div>
                  {canManage && (
                    <Btn onClick={() => toggleTech(u.id, on)} color={on ? C.rd : C.gn} variant={on ? 'ghost' : 'outline'} size="sm">
                      {on ? 'Retirer' : 'Assigner'}
                    </Btn>
                  )}
                </div>
              )
            })}
            </div>
        </div>

      <Divider title="💬 ANALYTICS" />
        <div>
            <StubNotice
              title="Analytics conversationnelle non branchée"
              detail="Aucun moteur d'analyse n'est encore connecté. Vos questions sont bien envoyées au serveur, qui répond explicitement qu'il ne peut pas y répondre et renvoie le contexte factuel de la machine. Aucune réponse n'est inventée."
            />
            <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 12 }}>
              {chat.map((m, i) => (
                <div key={i} style={{
                  marginBottom: 8, padding: '8px 12px', borderRadius: 8,
                  background: m.role === 'user' ? `${C.cy}12` : C.s2,
                  color: m.role === 'user' ? C.cy : C.t, fontSize: 13, whiteSpace: 'pre-wrap',
                }}>
                  {m.text}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={question}
                onChange={e => setQuestion(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') ask() }}
                placeholder="Combien de pannes ce mois-ci ?"
                style={{ flex: 1, background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, padding: '9px 12px', color: C.wh, fontSize: 13, outline: 'none' }}
              />
              <Btn onClick={ask} color={C.cy}>Envoyer</Btn>
            </div>
        </div>

    </div>
  )
}
