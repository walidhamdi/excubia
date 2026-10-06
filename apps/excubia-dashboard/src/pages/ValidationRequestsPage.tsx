import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Tabs } from '../components/ui/Tabs'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { socket } from '../services/socket'
import { can } from '../utils/permissions'
import type { CurrentUser, ValidationRequest } from '../types/domain'

/**
 * Demandes de validation — la vue web de la file (EXCUBIA-38).
 *
 * Deux lectures, selon les droits :
 *   - `validation:read-all` → toutes les demandes de la société (supervision) ;
 *   - sinon → les SIENNES seulement (`?assignedToMe`), comme le mobile.
 *
 * On ne répond qu'à une demande qui NOUS est adressée : le serveur rend 404
 * sinon. Le bouton n'apparaît donc que dans ce cas, plutôt que d'échouer.
 *
 * Le serveur fait foi sur les vocabulaires (400 hors liste) : les listes
 * ci-dessous en sont la copie d'affichage.
 */

const KIND_LABEL: Record<ValidationRequest['kind'], string> = {
  FAULT_REAL: 'Panne réelle ?',
  STOP_REASON: "Motif d'arrêt",
}
const LABELS: { value: NonNullable<ValidationRequest['label']>; text: string; color: string }[] = [
  { value: 'REAL_FAULT', text: 'Panne réelle', color: C.rd },
  { value: 'FALSE_ALARM', text: 'Fausse alarme', color: C.gn },
  { value: 'PLANNED_MAINTENANCE', text: 'Maintenance planifiée', color: C.pu },
]
const FAULT_TYPES: { value: NonNullable<ValidationRequest['faultType']>; text: string }[] = [
  { value: 'BearingWear', text: 'Usure roulement' },
  { value: 'OverCurrent', text: 'Surintensité' },
  { value: 'SensorFailure', text: 'Capteur défaillant' },
  { value: 'PacketLoss', text: 'Perte de paquets' },
]
const STOP_ANSWERS: { value: string; text: string }[] = [
  { value: 'BREAKDOWN', text: 'Panne' },
  { value: 'MAINTENANCE', text: 'Maintenance' },
  { value: 'SHIFT_END', text: 'Fin de poste' },
  { value: 'OTHER', text: 'Autre' },
]
const STATUS_COLOR: Record<ValidationRequest['status'], string> = {
  PENDING: C.am,
  ANSWERED: C.gn,
  EXPIRED: C.td,
}
const STATUS_TEXT: Record<ValidationRequest['status'], string> = {
  PENDING: 'En attente',
  ANSWERED: 'Répondue',
  EXPIRED: 'Expirée',
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('fr-FR') : '—')

const answerText = (r: ValidationRequest): string => {
  if (r.label) {
    const l = LABELS.find(x => x.value === r.label)?.text ?? r.label
    const f = r.faultType ? FAULT_TYPES.find(x => x.value === r.faultType)?.text ?? r.faultType : null
    return f ? `${l} — ${f}` : l
  }
  return STOP_ANSWERS.find(x => x.value === r.answer)?.text ?? r.answer ?? '—'
}

export function ValidationRequestsPage({
  currentUser,
  selectedCompanyId,
}: {
  currentUser: CurrentUser | null
  selectedCompanyId: string | null
}) {
  const companyView = can(currentUser, 'validation:read-all')
  const [rows, setRows] = useState<ValidationRequest[]>([])
  const [loadError, setLoadError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState<'PENDING' | 'ANSWERED' | 'EXPIRED' | 'ALL'>('PENDING')
  // Incrémenté après une réponse ou un événement socket : relance le chargement.
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    const path = companyView
      ? withCompany('/validation-requests', selectedCompanyId)
      : '/validation-requests?assignedToMe&pending=false'
    api.get(path)
      .then((data: ValidationRequest[]) => {
        if (cancelled) return
        setRows(data)
        setLoadError('')
        setLoaded(true)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setLoadError(apiErrorMessage(e))
        setLoaded(true)
      })
    return () => { cancelled = true }
  }, [companyView, selectedCompanyId, refreshKey])

  // Temps réel : une nouvelle question ou une réponse venue du mobile.
  useEffect(() => {
    const bump = () => setRefreshKey(k => k + 1)
    socket.on('validation:new', bump)
    socket.on('validation:answered', bump)
    return () => {
      socket.off('validation:new', bump)
      socket.off('validation:answered', bump)
    }
  }, [])

  const count = (s: ValidationRequest['status']) => rows.filter(r => r.status === s).length
  const visible = tab === 'ALL' ? rows : rows.filter(r => r.status === tab)

  // Dans la vue perso, toutes les lignes sont à moi ; dans la vue société, il
  // faut en être destinataire.
  const isMine = (r: ValidationRequest) =>
    !companyView || !!r.targets?.some(t => t.userId === currentUser?.id)
  const canAnswer = (r: ValidationRequest) =>
    r.status === 'PENDING' && can(currentUser, 'validation:answer') && isMine(r)

  return (
    <div>
      <SectionHeader
        title="✅ Demandes de validation"
        subtitle={companyView
          ? 'Toutes les questions posées aux techniciens de la société'
          : 'Les questions qui vous sont adressées'}
      />

      <Tabs
        tabs={[
          { id: 'PENDING', label: 'En attente', badge: count('PENDING') },
          { id: 'ANSWERED', label: 'Répondues' },
          { id: 'EXPIRED', label: 'Expirées' },
          { id: 'ALL', label: 'Toutes' },
        ]}
        active={tab}
        onChange={id => setTab(id as typeof tab)}
      >
        {!loaded && <EmptyState icon="⏳" text="Chargement..." />}
        {loaded && loadError && <EmptyState icon="⚠️" text={loadError} />}
        {loaded && !loadError && visible.length === 0 && (
          <EmptyState icon="📭" text="Aucune demande dans cette liste." />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visible.map(r => (
            <RequestCard
              key={r.id}
              request={r}
              showAnswer={canAnswer(r)}
              onAnswered={() => setRefreshKey(k => k + 1)}
            />
          ))}
        </div>
      </Tabs>
    </div>
  )
}

function RequestCard({
  request: r,
  showAnswer,
  onAnswered,
}: {
  request: ValidationRequest
  showAnswer: boolean
  onAnswered: () => void
}) {
  const [label, setLabel] = useState<ValidationRequest['label']>(null)
  const [faultType, setFaultType] = useState<ValidationRequest['faultType']>(null)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const send = async (body: Record<string, string>) => {
    setSending(true)
    setError('')
    try {
      await api.post(`/validation-requests/${r.id}/answer`, { ...body, ...(comment.trim() && { comment: comment.trim() }) })
      onAnswered()
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <Card style={{ borderLeft: `3px solid ${STATUS_COLOR[r.status]}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <span style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{r.machine?.name ?? '—'}</span>
          <span style={{ color: C.td, fontSize: 12, marginLeft: 8 }}>{KIND_LABEL[r.kind]}</span>
          <span style={{ color: C.td, fontSize: 12, marginLeft: 8 }}>· {r.metric}</span>
        </div>
        <Badge text={STATUS_TEXT[r.status]} color={STATUS_COLOR[r.status]} />
      </div>
      <div style={{ color: C.td, fontSize: 11, marginTop: 6 }}>
        Fenêtre {fmt(r.windowStart)} → {r.windowEnd ? fmt(r.windowEnd) : 'en cours'} · posée le {fmt(r.createdAt)}
      </div>

      {r.status === 'ANSWERED' && (
        <div style={{ marginTop: 8, fontSize: 13, color: C.t }}>
          <b>{answerText(r)}</b>
          {r.answeredBy?.name && <span style={{ color: C.td }}> — {r.answeredBy.name}, {fmt(r.answeredAt)}</span>}
          {r.comment && <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>« {r.comment} »</div>}
        </div>
      )}

      {showAnswer && (
        <div style={{ marginTop: 12, background: C.s2, borderRadius: 8, padding: 12 }}>
          <Input label="Commentaire (optionnel)" value={comment} onChange={setComment} placeholder="Ce que vous avez constaté" />
          {r.kind === 'FAULT_REAL' ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                {LABELS.map(l => (
                  <Btn key={l.value} size="sm" color={l.color} variant={label === l.value ? 'filled' : 'outline'}
                    onClick={() => { setLabel(l.value); if (l.value !== 'REAL_FAULT') setFaultType(null) }}>
                    {l.text}
                  </Btn>
                ))}
              </div>
              {label === 'REAL_FAULT' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <span style={{ color: C.td, fontSize: 12, alignSelf: 'center' }}>Type (optionnel) :</span>
                  {FAULT_TYPES.map(f => (
                    <Btn key={f.value} size="sm" color={C.cy} variant={faultType === f.value ? 'filled' : 'ghost'}
                      onClick={() => setFaultType(faultType === f.value ? null : f.value)}>
                      {f.text}
                    </Btn>
                  ))}
                </div>
              )}
              <Btn size="sm" color={C.gn} disabled={!label || sending}
                onClick={() => { if (label) void send({ label, ...(faultType && { faultType }) }) }}>
                {sending ? 'Envoi…' : 'Envoyer la réponse'}
              </Btn>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {STOP_ANSWERS.map(a => (
                <Btn key={a.value} size="sm" color={C.cy} variant="outline" disabled={sending}
                  onClick={() => void send({ answer: a.value })}>
                  {a.text}
                </Btn>
              ))}
            </div>
          )}
          {error && <div style={{ color: C.rd, fontSize: 12, marginTop: 8 }}>⚠️ {error}</div>}
        </div>
      )}
    </Card>
  )
}
