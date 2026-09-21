import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { Tabs } from '../components/ui/Tabs'
import { StubNotice } from '../components/ui/StubNotice'
import { DataTable, type Column } from '../components/ui/DataTable'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin } from '../utils/roles'
import type { Company, CurrentUser, Jetson, Machine } from '../types/domain'

const STATUS_LABEL: Record<Jetson['status'], string> = {
  UNALLOCATED: 'Non alloué', AVAILABLE: 'Disponible', BOUND: 'En service',
}
const STATUS_COLOR: Record<Jetson['status'], string> = {
  UNALLOCATED: C.td, AVAILABLE: C.cy, BOUND: C.gn,
}

const timeAgo = (iso: string | null): string => {
  if (!iso) return 'jamais'
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `il y a ${s}s`
  if (s < 3600) return `il y a ${Math.floor(s / 60)}min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)}h`
  return `il y a ${Math.floor(s / 86400)}j`
}
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR') : '—')

/**
 * Flotte de boîtiers, en table paginée. « Config » ouvre le détail à onglets.
 *
 * Deux mouvements distincts, comme au batch 4 : l'ALLOCATION (quelle usine
 * possède le boîtier — super-admin) et l'AFFECTATION (quelle machine il
 * surveille — admin d'usine).
 */
export function JetsonsTablePage({
  currentUser,
  companies,
  selectedCompanyId,
  onRefresh,
}: {
  currentUser: CurrentUser | null
  companies: Company[]
  selectedCompanyId: string
  /**
   * Recharge les données de l'application (machines incluses). Sans lui, un
   * bind fait ici laissait la colonne BOÎTIER de la table Machines afficher
   * « aucun » jusqu'au prochain login — la page Machines lit `machines` du
   * App, que cette page ne rafraîchissait pas.
   */
  onRefresh: () => void
}) {
  const superAdmin = isSuperAdmin(currentUser)

  const [jetsons, setJetsons] = useState<Jetson[]>([])
  const [machines, setMachines] = useState<Machine[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  /**
   * Le chargement de l'inventaire a échoué.
   *
   * Distinct d'`error`, qui couvre aussi les échecs d'action (allouer, lier).
   * Sans cette distinction, une flotte qu'on n'a PAS PU lire s'affichait
   * « Aucun boîtier » : le message le plus rassurant possible pour l'exact
   * moment où rien ne va. On ne montre donc la table que si la lecture a
   * abouti.
   */
  const [loadFailed, setLoadFailed] = useState(false)

  const [target, setTarget] = useState<Jetson | null>(null)
  const [tab, setTab] = useState('info')
  /** Renommage — le SEUL champ éditable d'un boîtier persisté. */
  const [editLabel, setEditLabel] = useState('')
  const [savingLabel, setSavingLabel] = useState(false)
  /** Capteurs déclarés / observés, chargés à l'ouverture de leur onglet. */
  const [sensors, setSensors] = useState<any>(null)
  const [history, setHistory] = useState<any[]>([])
  const [commandResult, setCommandResult] = useState<string>('')

  /**
   * Boîtiers vus sur le réseau mais PAS ENCORE configurés.
   *
   * Ils ne sont pas en base : le serveur les tient en mémoire. Tant qu'on ne
   * les a pas adoptés, ils n'existent nulle part ailleurs — c'est ce qui
   * empêche un appareil de passage de laisser une ligne orpheline derrière lui.
   */
  const [detected, setDetected] = useState<any[]>([])
  const [adopting, setAdopting] = useState<any | null>(null)
  const [adoptLabel, setAdoptLabel] = useState('')
  const [adoptCompany, setAdoptCompany] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [label, setLabel] = useState('')
  // Matricule collé depuis l'appareil (ou le simulateur) quand il en porte
  // déjà un. Vide = le serveur le génère.
  const [pastedMatricule, setPastedMatricule] = useState('')
  const [created, setCreated] = useState<Jetson | null>(null)

  const load = async () => {
    setError(''); setLoadFailed(false); setLoading(true)
    try {
      const [j, m] = await Promise.all([
        api.get(withCompany('/jetsons', selectedCompanyId)),
        api.get(withCompany('/machines', selectedCompanyId)).catch(() => []),
      ])
      // Une réponse non-tableau (corps inattendu) casserait le rendu plus loin
      // dans un écran blanc ; on la traite comme un échec de lecture.
      if (!Array.isArray(j)) throw new Error('Réponse inattendue du serveur pour la flotte.')
      setJetsons(j); setMachines(Array.isArray(m) ? m : [])
      // Réservé au super-admin : un non-configuré n'appartient à personne.
      if (superAdmin) {
        setDetected(await api.get('/jetsons/detected').catch(() => []))
      }
    } catch (e) {
      setJetsons([]); setLoadFailed(true); setError(apiErrorMessage(e))
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [selectedCompanyId])

  // L'historique n'est chargé qu'à l'ouverture de son onglet.
  useEffect(() => {
    if (!target || tab !== 'history') return
    api.get(`/jetsons/${target.id}/history`).then(setHistory).catch(() => setHistory([]))
  }, [target, tab])

  useEffect(() => {
    if (!target || tab !== 'sensors') { return }
    setSensors(null)
    api.get(`/jetsons/${target.id}/sensors`).then(setSensors).catch(() => setSensors(null))
  }, [target, tab])

  const act = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
      await load()
      if (target) setTarget(await api.get(`/jetsons/${target.id}`).catch(() => null))
      // Un bind/unbind/allocate change ce que les AUTRES pages affichent
      // (colonne BOÎTIER, onglet Jetson d'une machine) : on remonte le
      // rafraîchissement au niveau qui possède ces données.
      onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  const sendCommand = async (command: string) => {
    if (!target) return
    setCommandResult('')
    try {
      const res = await api.post(`/jetsons/${target.id}/command`, { command })
      // Le serveur répond `delivered: false` tant qu'aucun canal n'existe.
      // On affiche SA réponse — surtout pas un faux succès.
      setCommandResult(res.delivered ? `Commande « ${command} » transmise.` : res.detail)
    } catch (e) { setCommandResult(apiErrorMessage(e)) }
  }

  const create = async () => {
    setError('')
    try {
      const j = await api.post('/jetsons', {
        label: label.trim() || undefined,
        companyId: selectedCompanyId || undefined,
        matricule: pastedMatricule.trim() || undefined,
      })
      setCreated(j); await load(); onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  const copy = (text: string) => navigator.clipboard?.writeText(text)

  /**
   * Renomme le boîtier. Ne touche à rien d'autre — surtout pas au matricule,
   * qui n'est pas modifiable : c'est l'identité que l'appareil émet.
   */
  const rename = async () => {
    if (!target || savingLabel) return
    setSavingLabel(true); setError('')
    try {
      const updated = await api.patch(`/jetsons/${target.id}`, { label: editLabel.trim() || null })
      setTarget(updated)
      await load(); onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) } finally { setSavingLabel(false) }
  }

  const { askPassword } = useConfirmPassword()

  /**
   * Retire le boîtier de la flotte — irréversible.
   *
   * Le message dit exactement ce qui part et ce qui reste : la confusion
   * possible ici, c'est de croire qu'on efface aussi l'historique de la
   * machine surveillée. Ce n'est pas le cas.
   */
  const remove = (j: Jetson) => {
    const name = j.label ?? j.matricule.slice(0, 8)
    askPassword(
      '🗑️ Supprimer le boîtier',
      `« ${name} » sera définitivement retiré de la flotte, avec son dernier heartbeat et son `
      + `historique d'affectations.`
      + (j.machine ? ` Il est actuellement lié à « ${j.machine.name} » : il en sera d'abord détaché.` : '')
      + ` La machine, ses événements et ses ordres de réparation sont conservés.`,
      async () => {
        try {
          setError('')
          await api.del(`/jetsons/${j.id}`)
          setTarget(null)
          await load(); onRefresh()
        } catch (e) { setError(apiErrorMessage(e)) }
      },
    )
  }

  /**
   * Écarte un détecté de la liste. Ce n'est PAS une suppression : il n'est pas
   * en base. S'il continue d'émettre, il reviendra — masquer durablement un
   * appareil qui parle reviendrait à se cacher un fait du réseau.
   */
  const dismiss = async (matricule: string) => {
    setError('')
    try {
      await api.del(`/jetsons/detected/${encodeURIComponent(matricule)}`)
      await load()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  /** L'adoption est le SEUL geste qui écrit le boîtier en base. */
  const adopt = async () => {
    if (!adopting) return
    setError('')
    try {
      await api.post('/jetsons/adopt', {
        matricule: adopting.matricule,
        label: adoptLabel.trim() || undefined,
        companyId: adoptCompany || undefined,
      })
      setAdopting(null)
      await load(); onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  const bindable = (j: Jetson) =>
    machines.filter(m => m.companyId === j.companyId && (!m.jetson || m.jetson.id === j.id))

  const columns: Column<Jetson>[] = [
    {
      key: 'label', label: 'BOÎTIER', sortValue: j => j.label ?? j.matricule,
      render: j => (
        <div>
          <div style={{ color: C.wh, fontWeight: 600 }}>{j.label ?? 'Sans nom'}</div>
          {/* Matricule COMPLET : c'est la clé d'alignement avec l'appareil,
              une version tronquée ne peut être ni comparée ni collée. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <code style={{ color: C.td, fontSize: 10, wordBreak: 'break-all' }}>{j.matricule}</code>
            <button
              onClick={e => { e.stopPropagation(); copy(j.matricule) }}
              title="Copier le matricule"
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: C.cy, padding: 0, flexShrink: 0 }}
            >📋</button>
          </div>
        </div>
      ),
    },
    {
      key: 'status', label: 'STATUT', sortValue: j => j.status,
      render: j => <Badge text={STATUS_LABEL[j.status]} color={STATUS_COLOR[j.status]} />,
    },
    {
      key: 'online', label: 'PRÉSENCE', sortValue: j => (j.online ? 1 : 0),
      render: j => (
        <div>
          <Badge text={j.online ? '🟢 en ligne' : '⚫ hors ligne'} color={j.online ? C.gn : C.td} />
          <div style={{ color: C.td, fontSize: 10, marginTop: 3 }}>
            {timeAgo(j.lastHeartbeatAt ?? j.lastSeenAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'machine', label: 'MACHINE', sortValue: j => j.machine?.name ?? '',
      render: j => j.machine ? <span style={{ color: C.t }}>{j.machine.name}</span> : <span style={{ color: C.td }}>—</span>,
    },
    ...(superAdmin ? [{
      key: 'company', label: 'SOCIÉTÉ', sortValue: (j: Jetson) => j.company?.name ?? '',
      render: (j: Jetson) => j.company ? <Badge text={j.company.name} color={C.pu} /> : <Badge text="pool" color={C.td} />,
    } as Column<Jetson>] : []),
  ]

  return (
    <div>
      <SectionHeader
        title="📡 Flotte Jetson"
        subtitle={loadFailed ? 'inventaire indisponible' : `${jetsons.length} boîtier(s)`}
        action={superAdmin ? (
          <div style={{ marginRight: 50 }}>
            <Btn onClick={() => { setLabel(''); setPastedMatricule(''); setCreated(null); setError(''); setCreateOpen(true) }} color={C.gn}>
              + Déclarer un boîtier
            </Btn>
          </div>
        ) : undefined}
      />

      {error && (
        <Card style={{ marginBottom: 14, borderColor: `${C.rd}40` }}>
          <div style={{ color: C.rd, fontSize: 13, fontWeight: 600 }}>⚠️ {error}</div>
          {loadFailed && (
            <div style={{ color: C.td, fontSize: 12, marginTop: 8, lineHeight: 1.6 }}>
              L'inventaire n'a pas pu être lu — ce n'est pas une flotte vide. Tant que cette erreur
              persiste, aucune ligne affichée ici ne serait fiable.
              <div style={{ marginTop: 10 }}>
                <Btn onClick={load} color={C.cy} variant="outline" size="sm">↻ Réessayer</Btn>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* La table n'est rendue que si la lecture a abouti : afficher un
          « Aucun boîtier » après un échec ferait passer une panne pour un
          inventaire vide. */}
      {!loadFailed && (
        <DataTable
          rows={jetsons}
          columns={columns}
          rowKey={j => j.id}
          onConfig={j => { setTarget(j); setTab('info'); setCommandResult(''); setEditLabel(j.label ?? '') }}
          rowActions={superAdmin ? (j => (
            <Btn onClick={() => remove(j)} color={C.rd} variant="ghost" size="sm">🗑️</Btn>
          )) : undefined}
          searchValues={j => [j.label ?? '', j.matricule, j.machine?.name ?? '', j.company?.name ?? '', j.status]}
          loading={loading}
          emptyIcon="📡"
          emptyText={superAdmin
            ? 'Aucun boîtier déclaré. Utilisez « + Déclarer un boîtier » pour en créer un ; son matricule sera à flasher.'
            : "Aucun boîtier alloué à votre société. La plateforme vous en attribue depuis son pool."}
        />
      )}

      {/* ---- Détectés : vus sur le réseau, pas encore configurés ---- */}
      {superAdmin && detected.length > 0 && (
        <Card style={{ marginTop: 18, borderColor: `${C.am}40` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
            <span style={{ color: C.am, fontSize: 14, fontWeight: 700 }}>🛰️ Détectés — non configurés</span>
            <Badge text={String(detected.length)} color={C.am} />
          </div>
          <div style={{ color: C.td, fontSize: 12, marginBottom: 12, lineHeight: 1.6 }}>
            Ces boîtiers parlent sur le réseau mais <b>ne sont pas enregistrés</b> : rien n'est écrit
            en base tant que vous ne les adoptez pas. Un appareil de passage ne laisse donc aucune
            trace. Cette liste est en mémoire et repart à zéro si le serveur redémarre.
          </div>

          {detected.map(d => (
            <div key={d.matricule} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, background: C.s2, borderRadius: 8, padding: '10px 12px', marginBottom: 6, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ color: C.wh, fontWeight: 600 }}>{d.label ?? 'Sans nom'}</span>
                  <Badge text={d.online ? '🟢 en ligne' : '⚫ hors ligne'} color={d.online ? C.gn : C.td} />
                  <Badge text={d.source} color={C.pu} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                  <code style={{ color: C.td, fontSize: 10, wordBreak: 'break-all' }}>{d.matricule}</code>
                  <button onClick={() => copy(d.matricule)} title="Copier le matricule"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: C.cy, padding: 0 }}>📋</button>
                </div>
                <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>
                  {d.ip ?? 'IP inconnue'} · vu {timeAgo(d.lastSeenAt)}
                  {d.sensors?.length > 0 && ` · ${d.sensors.join(', ')}`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Btn onClick={() => { setError(''); setAdopting(d); setAdoptLabel(d.label ?? ''); setAdoptCompany(selectedCompanyId) }} color={C.gn}>
                  ✅ Configurer / Adopter
                </Btn>
                <Btn onClick={() => dismiss(d.matricule)} color={C.td} variant="ghost" size="sm">
                  Ignorer
                </Btn>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* ---- Adoption : c'est ce geste qui persiste ---- */}
      <Modal title="✅ Adopter le boîtier" open={!!adopting} onClose={() => setAdopting(null)} width={560}>
        {adopting && (
          <div>
            <div style={{ background: C.s2, borderRadius: 10, padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 11, color: C.td }}>MATRICULE PRÉSENTÉ PAR L'APPAREIL</div>
              <code style={{ fontSize: 12, color: C.t, wordBreak: 'break-all' }}>{adopting.matricule}</code>
              <div style={{ fontSize: 11, color: C.td, marginTop: 6 }}>
                {adopting.ip ?? 'IP inconnue'} · {adopting.online ? 'en ligne' : 'hors ligne'}
              </div>
            </div>

            <Input label="Nom du boîtier" value={adoptLabel} onChange={setAdoptLabel} placeholder="Jetson atelier 3" />
            <Select
              label="Usine propriétaire"
              value={adoptCompany}
              onChange={setAdoptCompany}
              options={[{ value: '', label: '— Pool plateforme (allouer plus tard) —' }, ...companies.map(c => ({ value: c.id, label: c.name }))]}
            />
            <div style={{ fontSize: 11, color: C.td, marginBottom: 14, lineHeight: 1.6 }}>
              L'adoption crée l'enregistrement en base avec ce matricule — l'appareil se
              reconnaîtra au battement suivant, sans redémarrage. Vous pourrez l'allouer et le lier
              à une machine ensuite.
            </div>
            {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn onClick={() => setAdopting(null)} color={C.td} variant="outline">Annuler</Btn>
              <Btn onClick={adopt} color={C.gn}>Adopter</Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- Config d'un boîtier ---- */}
      <Modal
        title={target ? `⚙️ ${target.label ?? target.matricule.slice(0, 8)}` : ''}
        open={!!target}
        onClose={() => setTarget(null)}
        width={620}
      >
        {target && (
          <Tabs
            tabs={[
              { id: 'info', label: 'ℹ️ Identité' },
              { id: 'sensors', label: '📡 Capteurs' },
              { id: 'history', label: '📜 Historique' },
              { id: 'actions', label: '🎛️ Actions' },
            ]}
            active={tab}
            onChange={setTab}
          >
            {tab === 'info' && (
              <div>
                {/* Nom : le seul champ modifiable d'un boîtier persisté. */}
                <Input label="Nom du boîtier" value={editLabel} onChange={setEditLabel} placeholder="Jetson atelier 3" />
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: -6, marginBottom: 16 }}>
                  <Btn onClick={rename} color={C.gn} size="sm"
                       disabled={savingLabel || editLabel.trim() === (target.label ?? '')}>
                    {savingLabel ? 'Enregistrement…' : 'Renommer'}
                  </Btn>
                  <span style={{ fontSize: 11, color: C.td }}>
                    Le renommage n'affecte que l'inventaire — l'appareil ne s'en aperçoit pas.
                  </span>
                </div>

                <div style={{ background: C.s2, borderRadius: 10, padding: 12, marginBottom: 14 }}>
                  <div style={{ fontSize: 11, color: C.td }}>MATRICULE (flashé sur le boîtier) — 🔒 non modifiable</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <code style={{ fontSize: 12, color: C.t, wordBreak: 'break-all' }}>{target.matricule}</code>
                    <Btn onClick={() => copy(target.matricule)} color={C.cy} variant="outline" size="sm">📋 Copier</Btn>
                  </div>
                  <div style={{ fontSize: 11, color: C.td, marginTop: 6 }}>
                    C'est l'identité que l'appareil émet. La changer ici ne changerait rien de son
                    côté : il continuerait de publier l'ancienne, et cet enregistrement ne
                    correspondrait plus à aucun boîtier. Elle se fixe à la déclaration ou à
                    l'adoption, jamais après.
                  </div>
                  <div style={{ fontSize: 11, color: C.td, marginTop: 8 }}>
                    {STATUS_LABEL[target.status]} · {target.online ? 'en ligne' : 'hors ligne'} ·
                    dernier signe de vie {timeAgo(target.lastHeartbeatAt ?? target.lastSeenAt)}
                    {target.lastKnownIp && <> · {target.lastKnownIp}</>}
                  </div>
                </div>

                {superAdmin && (
                  <>
                    <Select
                      label="Usine propriétaire"
                      value={target.companyId ?? ''}
                      onChange={v => act(() => api.post(`/jetsons/${target.id}/allocate`, { companyId: v || null }))}
                      options={[{ value: '', label: '— Pool plateforme —' }, ...companies.map(c => ({ value: c.id, label: c.name }))]}
                    />
                    <div style={{ fontSize: 11, color: C.td, marginTop: -8, marginBottom: 16 }}>
                      Détachez-le de sa machine avant de le transférer.
                    </div>
                  </>
                )}

                {target.status === 'UNALLOCATED' ? (
                  <div style={{ color: C.am, fontSize: 12 }}>
                    Ce boîtier n'appartient à aucune usine — allouez-le d'abord.
                  </div>
                ) : (
                  <Select
                    label="Machine surveillée"
                    value={target.machineId ?? ''}
                    onChange={v => act(() => v
                      ? api.post(`/jetsons/${target.id}/bind`, { machineId: v })
                      : api.post(`/jetsons/${target.id}/unbind`, {}))}
                    options={[
                      { value: '', label: '— Aucune (disponible) —' },
                      ...bindable(target).map(m => ({ value: m.id, label: `${m.name}${m.zone ? ` — ${m.zone}` : ''}` })),
                    ]}
                  />
                )}
              </div>
            )}

            {tab === 'info' && superAdmin && (
              <div style={{ marginTop: 18, paddingTop: 12, borderTop: `1px solid ${C.b}` }}>
                <Btn onClick={() => remove(target)} color={C.rd} variant="ghost" size="sm">
                  🗑️ Supprimer ce boîtier de la flotte
                </Btn>
              </div>
            )}

            {tab === 'sensors' && (
              <div>
                <div style={{ fontSize: 11, color: C.td, marginBottom: 14, lineHeight: 1.6 }}>
                  🔒 <b>Lecture seule.</b> Un appareil produit ses propres données — on ne règle pas
                  ses capteurs depuis Excubia. Pour un boîtier <i>simulé</i>, cela se fait dans le
                  simulateur ; pour un boîtier <i>réel</i>, cela demanderait un canal de commande
                  qui n'existe pas.
                </div>

                {!sensors && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}

                {sensors && (
                  <>
                    <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>
                      DÉCLARÉS À L'ENRÔLEMENT
                    </div>
                    {sensors.declared.length === 0 ? (
                      <div style={{ color: C.td, fontSize: 12, marginBottom: 16 }}>
                        L'appareil n'a annoncé aucun capteur.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
                        {sensors.declared.map((t: string) => <Badge key={t} text={t} color={C.pu} />)}
                      </div>
                    )}

                    <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>
                      OBSERVÉS DANS LA TÉLÉMÉTRIE
                      {sensors.since && (
                        <span style={{ color: C.td, fontWeight: 400 }}> — depuis l'affectation du {fmt(sensors.since)}</span>
                      )}
                    </div>
                    {!target.machineId && (
                      <div style={{ color: C.am, fontSize: 12 }}>
                        Ce boîtier n'est lié à aucune machine : ses mesures ne sont rattachées à rien,
                        donc rien à observer.
                      </div>
                    )}
                    {target.machineId && sensors.observed.length === 0 && (
                      <div style={{ color: C.am, fontSize: 12 }}>
                        Aucune mesure reçue depuis l'affectation.
                      </div>
                    )}
                    {sensors.observed.map((o: any) => {
                      // Déclaré mais jamais vu = un capteur annoncé qui ne parle
                      // pas. L'écart entre les deux listes est le diagnostic.
                      const undeclared = sensors.declared.length > 0
                        && !sensors.declared.some((d: string) => d.toUpperCase() === o.type.toUpperCase())
                      return (
                        <div key={o.type} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.s2, borderRadius: 8, padding: '8px 12px', marginBottom: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Badge text={o.type} color={C.cy} />
                            {undeclared && <span style={{ color: C.am, fontSize: 11 }}>non déclaré</span>}
                          </div>
                          <span style={{ color: C.td, fontSize: 11 }}>
                            {o.count} mesure(s) · dernière {timeAgo(o.lastAt)}
                          </span>
                        </div>
                      )
                    })}

                    {sensors.declared
                      .filter((d: string) => !sensors.observed.some((o: any) => o.type.toUpperCase() === d.toUpperCase()))
                      .map((d: string) => (
                        <div key={'silent-' + d} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.s2, borderRadius: 8, padding: '8px 12px', marginBottom: 6, borderLeft: `3px solid ${C.am}` }}>
                          <Badge text={d} color={C.am} />
                          <span style={{ color: C.am, fontSize: 11 }}>déclaré, jamais reçu</span>
                        </div>
                      ))}
                  </>
                )}
              </div>
            )}

            {tab === 'history' && (
              <div>
                <div style={{ fontSize: 11, color: C.td, marginBottom: 12 }}>
                  Où ce boîtier a été branché, du plus récent au plus ancien.
                </div>
                {history.length === 0 && (
                  <div style={{ color: C.td, fontSize: 13 }}>Aucune affectation enregistrée.</div>
                )}
                {history.map(h => (
                  <div key={h.id} style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: `1px solid ${C.b}33` }}>
                    <span style={{ fontSize: 15 }}>{h.unboundAt ? '⚪' : '🟢'}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ color: C.wh, fontSize: 13 }}>
                        {h.machine?.name ?? '—'}
                        {h.machine?.zone && <span style={{ color: C.td }}> — {h.machine.zone}</span>}
                      </div>
                      <div style={{ color: C.td, fontSize: 11 }}>
                        {fmt(h.boundAt)} → {h.unboundAt ? fmt(h.unboundAt) : <span style={{ color: C.gn }}>en cours</span>}
                        {h.company && <> · {h.company.name}</>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'actions' && (
              <div>
                <StubNotice
                  title="Canal de commande non implémenté"
                  detail="Le serveur ne publie aujourd'hui aucun message vers les boîtiers, et le firmware edge n'écoute aucun topic. Les boutons ci-dessous appellent bien le serveur, qui répond explicitement que la commande n'a été transmise à personne. Rien n'est simulé."
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  <Btn onClick={() => sendCommand('power')} color={C.am} variant="outline" size="sm">⏻ On / Off</Btn>
                  <Btn onClick={() => sendCommand('refresh')} color={C.cy} variant="outline" size="sm">🔄 Rafraîchir</Btn>
                  <Btn onClick={() => sendCommand('check-sensors')} color={C.pu} variant="outline" size="sm">🔍 Vérifier les capteurs</Btn>
                </div>
                {commandResult && (
                  <div style={{ background: C.s2, borderRadius: 8, padding: 12, color: C.t, fontSize: 12 }}>
                    {commandResult}
                  </div>
                )}
              </div>
            )}
          </Tabs>
        )}
      </Modal>

      {/* ---- Déclaration d'un boîtier ---- */}
      <Modal title={created ? '✅ Boîtier déclaré' : '📡 Déclarer un boîtier'} open={createOpen} onClose={() => setCreateOpen(false)}>
        {created ? (
          <div>
            <div style={{ background: C.s2, border: `1px solid ${C.am}40`, borderRadius: 10, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 11, color: C.td, marginBottom: 6 }}>MATRICULE — À FLASHER SUR LE BOÎTIER</div>
              <code style={{ fontSize: 14, color: C.am, wordBreak: 'break-all' }}>{created.matricule}</code>
            </div>
            <div style={{ fontSize: 11, color: C.td, marginBottom: 14 }}>
              C'est la seule chose à graver. Le déplacer ensuite d'une machine ou d'une usine à
              l'autre ne demandera plus jamais d'y toucher.
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={() => navigator.clipboard?.writeText(created.matricule)} color={C.cy} variant="outline">Copier</Btn>
              <Btn onClick={() => setCreateOpen(false)} color={C.gn}>Terminé</Btn>
            </div>
          </div>
        ) : (
          <div>
            <Input label="Nom du boîtier (optionnel)" value={label} onChange={setLabel} placeholder="Jetson atelier 3" />
            <Input
              label="Matricule (optionnel — si l'appareil en porte déjà un)"
              value={pastedMatricule}
              onChange={setPastedMatricule}
              placeholder="vide = généré par Excubia"
            />
            <div style={{ fontSize: 11, color: C.td, marginBottom: 14, lineHeight: 1.6 }}>
              Vide : Excubia génère le matricule, à flasher/coller ensuite sur l'appareil.
              Rempli : l'enregistrement matchera l'appareil qui porte déjà ce matricule.
              <br />
              ⚠️ Un boîtier qui s'est <b>déjà enrôlé</b> est déjà dans cette table — adoptez-le
              (allouer + lier), ne le redéclarez pas.
              <br />
              {selectedCompanyId
                ? 'Le boîtier sera alloué à la société sélectionnée.'
                : 'Sans société sélectionnée, il rejoint le pool plateforme.'}
            </div>
            {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={create} color={C.gn}>Déclarer</Btn>
              <Btn onClick={() => setCreateOpen(false)} color={C.td} variant="outline">Annuler</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
