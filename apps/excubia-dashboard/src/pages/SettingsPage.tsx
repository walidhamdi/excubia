import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Divider } from '../components/ui/Divider'
import { RolesPermissionsSection } from '../components/RolesPermissionsSection'
import { EscalationCoverage } from '../components/EscalationCoverage'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { Toggle } from '../components/ui/Toggle'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin } from '../utils/roles'
import type { CurrentUser, EscalationRule, Machine, PlannedStop, User } from '../types/domain'
import { can } from '../utils/permissions'

const STOP_TYPE_LABELS: Record<string, string> = {
  SHIFT_CHANGE: "🔄 Changement d'équipe",
  BREAK: '☕ Pause',
  PREVENTIVE: '🔧 Maintenance préventive',
  PRODUCTION_CHANGE: '🏭 Changement production',
  CALIBRATION: '📐 Calibration',
  WEEKEND: '📅 Weekend',
  CUSTOM: '📝 Autre',
}

const fmt = (iso: string) => new Date(iso).toLocaleString('fr-FR')

/** Canaux du modèle serveur. */
const CHANNELS = ['push', 'sms', 'email', 'call']

/**
 * Icône + libellé par canal, pour lire l'échelle sans décoder des mots-clés.
 *
 * Correspondance insensible à la casse : d'anciens niveaux portent `SMS` en
 * majuscules (saisie via l'API), les nouveaux `sms`. Un canal non reconnu
 * s'affiche tel quel plutôt que de disparaître.
 */
const CHANNEL_LABEL: Record<string, string> = {
  push: '📱 Push', sms: '💬 SMS', email: '📧 Email', call: '📞 Appel',
}
const channelLabel = (c: string): string => CHANNEL_LABEL[c?.toLowerCase()] ?? c

/** « immédiat » plutôt que « après 0 min » — c'est ce qu'on veut lire. */
const delayLabel = (minutes: number): string =>
  minutes <= 0 ? 'immédiat'
    : minutes < 60 ? `après ${minutes} min`
    : minutes % 60 === 0 ? `après ${minutes / 60} h`
    : `après ${Math.floor(minutes / 60)} h ${minutes % 60} min`

/** Un niveau en cours d'édition. `id` absent = niveau encore à créer. */
type LevelDraft = {
  id?: string
  name: string
  level: number
  delayMinutes: number
  channels: string[]
  userIds: string[]
}

/**
 * Réglages par client — une seule page, découpée par des séparateurs.
 *
 * Pas d'onglets ici, à dessein : un onglet cache ce qu'on n'a pas ouvert, et
 * un réglage qu'on ne voit pas est un réglage qu'on ne vérifie pas. Sur une
 * page de configuration, la lecture verticale d'un seul tenant vaut mieux que
 * trois panneaux dont on ne connaît que le premier.
 *
 * L'escalade était jusqu'ici partagée entre toutes les usines : le matching se
 * faisait par égalité de libellé de zone, sans borne de société. Ces règles
 * sont désormais scopées, et c'est ici que chaque client configure les siennes.
 *
 * Un super-admin bascule de société via le sélecteur de l'en-tête et voit —
 * et modifie — les réglages du client sélectionné.
 */
export function SettingsPage({
  currentUser,
  selectedCompanyId,
  companyName,
  machines,
  staff,
  plannedStops,
  onRefresh,
}: {
  currentUser: CurrentUser | null
  selectedCompanyId: string
  companyName: string | null
  machines: Machine[]
  /** Personnel de la société affichée — déjà scopé par App. */
  staff: User[]
  plannedStops: PlannedStop[]
  onRefresh: () => void
}) {
  const { askPassword } = useConfirmPassword()

  const superAdmin = isSuperAdmin(currentUser)
  // Gating PAR PERMISSION et non par nom de rôle : avec des rôles créés à la
  // souris, « est-ce un admin ? » n'a plus de réponse. UX seulement — le
  // serveur refuse de lui-même (403 nommant la permission manquante).
  const canEdit = can(currentUser, 'escalation:manage')
  // Le serveur refuse une création sans société cible pour un super-admin.
  const needsCompany = superAdmin && !selectedCompanyId

  const [error, setError] = useState('')
  const fail = (e: unknown) => setError(apiErrorMessage(e))

  // ---- Escalade ----------------------------------------------------------
  const [rules, setRules] = useState<EscalationRule[]>([])
  const [loadingRules, setLoadingRules] = useState(true)
  const [ruleOpen, setRuleOpen] = useState(false)
  /** Règle en cours de modification, ou null pour une création. */
  const [editingRule, setEditingRule] = useState<EscalationRule | null>(null)
  const [ruleForm, setRuleForm] = useState({ name: '', machineId: '', zone: '', brand: '', machineType: '', isDefault: false, isActive: true })
  /**
   * Niveaux édités DANS la modale de règle.
   *
   * Ils ne se configuraient qu'après création, sur un autre écran — et une
   * règle sans niveau ne prévient personne. Créer les deux d'un seul geste
   * supprime l'état intermédiaire où la règle existe sans destinataire.
   */
  const [levels, setLevels] = useState<LevelDraft[]>([])

  const loadRules = async () => {
    try {
      // Le sélecteur de société, comme partout ailleurs. Sans lui, un
      // super-admin voyait TOUTES les règles quelle que soit la société
      // affichée — la règle d'Excubia Demo s'affichait sous SKANDER COMPANY.
      // Le serveur filtrait correctement ; c'est la requête qui ne le lui
      // demandait pas.
      setRules(await api.get(withCompany('/escalation/rules', selectedCompanyId)))
    } catch { setRules([]) } finally { setLoadingRules(false) }
  }
  useEffect(() => { loadRules() }, [selectedCompanyId])

  const openCreateRule = () => {
    setError('')
    setEditingRule(null)
    setRuleForm({ name: '', machineId: '', zone: '', brand: '', machineType: '', isDefault: false, isActive: true })
    // Un premier niveau prêt à remplir : une règle à zéro niveau est le seul
    // état dont on est sûr qu'il ne sert à rien.
    setLevels([{ name: 'Niveau 1', level: 1, delayMinutes: 10, channels: ['push'], userIds: [] }])
    setRuleOpen(true)
  }

  const openEditRule = (r: EscalationRule) => {
    setError('')
    setEditingRule(r)
    setRuleForm({
      name: r.name, machineId: (r as { machineId?: string | null }).machineId ?? '',
      zone: r.zone ?? '', brand: r.brand ?? '', machineType: r.machineType ?? '',
      isDefault: r.isDefault, isActive: r.isActive,
    })
    setLevels((r.levels ?? []).map(l => ({
      id: l.id, name: l.name, level: l.level, delayMinutes: l.delayMinutes,
      channels: l.channels ?? [],
      userIds: (l.users ?? []).map((u: any) => u.userId ?? u.id),
    })))
    setRuleOpen(true)
  }

  const addLevel = () => setLevels(ls => [...ls, {
    name: `Niveau ${ls.length + 1}`, level: ls.length + 1,
    delayMinutes: 10 * (ls.length + 1), channels: ['push'], userIds: [],
  }])
  const patchLevel = (i: number, patch: Partial<LevelDraft>) =>
    setLevels(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  // Les rangs sont renumérotés : un « niveau 3 » sans niveau 2 escaladerait
  // dans un ordre que personne n'a voulu.
  const removeLevel = (i: number) =>
    setLevels(ls => ls.filter((_, k) => k !== i).map((l, k) => ({ ...l, level: k + 1 })))
  const toggleChannel = (i: number, ch: string) =>
    patchLevel(i, {
      channels: levels[i].channels.includes(ch)
        ? levels[i].channels.filter(c => c !== ch)
        : [...levels[i].channels, ch],
    })
  const toggleUser = (i: number, userId: string) =>
    patchLevel(i, {
      userIds: levels[i].userIds.includes(userId)
        ? levels[i].userIds.filter(u => u !== userId)
        : [...levels[i].userIds, userId],
    })

  /**
   * Crée ou modifie, selon `editingRule`. Un seul formulaire : les champs sont
   * les mêmes, et en dupliquer un second les ferait diverger au premier ajout.
   *
   * La société n'est jamais envoyée — elle vient du contexte côté serveur, et
   * une règle ne change pas de propriétaire par une modification.
   */
  const saveRule = async () => {
    setError('')
    const payload = {
      name: ruleForm.name.trim(),
      machineId: ruleForm.machineId || null,
      zone: ruleForm.zone || null,
      brand: ruleForm.brand || null,
      machineType: ruleForm.machineType || null,
      isDefault: ruleForm.isDefault,
      isActive: ruleForm.isActive,
      // Les niveaux partent avec la règle : le serveur écrit les deux dans une
      // seule transaction.
      levels: levels.map((l, i) => ({ ...l, level: i + 1, name: l.name.trim() || `Niveau ${i + 1}` })),
    }
    try {
      if (editingRule) {
        // Pas de `companyId` à la modification : une règle ne change pas de
        // propriétaire, et le serveur écarte le champ de toute façon.
        await api.put(`/escalation/rules/${editingRule.id}`, payload)
      } else {
        // À la CRÉATION en revanche, le serveur exige la société cible d'un
        // super-admin — il n'en possède aucune dont il pourrait hériter. Pour
        // un CLIENT_ADMIN le champ est vide et le serveur le remplit avec la
        // sienne ; s'il nommait une autre société, il prendrait 403.
        await api.post('/escalation/rules', {
          ...payload,
          companyId: selectedCompanyId || undefined,
        })
      }
      setRuleOpen(false)
      setEditingRule(null)
      loadRules()
    } catch (e) { fail(e) }
  }

  const removeRule = async (id: string) => {
    setError('')
    try { await api.del(`/escalation/rules/${id}`); loadRules() } catch (e) { fail(e) }
  }

  // ---- Arrêts planifiés --------------------------------------------------
  // Gestion transverse : toutes les machines de la société d'un coup. Les
  // arrêts d'UNE machine restent aussi éditables depuis son panneau Config —
  // c'est la même table, vue depuis les deux bouts.
  const [stopOpen, setStopOpen] = useState(false)
  const [stopForm, setStopForm] = useState({
    machineId: '', type: 'PREVENTIVE', description: '', startAt: '', endAt: '', createdBy: 'admin',
  })

  const createStop = async () => {
    if (!stopForm.machineId || !stopForm.startAt || !stopForm.endAt) return
    setError('')
    try {
      await api.post('/escalation/planned-stops', stopForm)
      setStopOpen(false)
      onRefresh()
    } catch (e) { fail(e) }
  }

  const removeStop = (ps: PlannedStop) => {
    askPassword(
      '🗑️ Supprimer arrêt planifié',
      `L'arrêt "${STOP_TYPE_LABELS[ps.type] ?? ps.type}" de la machine ${ps.machine?.name} sera supprimé.`,
      async () => {
        try { await api.del(`/escalation/planned-stops/${ps.id}`); onRefresh() } catch (e) { fail(e) }
      },
    )
  }

  // ---- Apprentissage -----------------------------------------------------
  // `learningMode` a trois valeurs côté serveur. L'interrupteur porte la
  // question binaire — apprend / alerte —, et le choix Rodage vs Validation
  // n'apparaît que quand il est allumé, là où il a un sens. Le réduire à deux
  // états aurait rendu VALIDATION inatteignable depuis l'interface.
  const [busy, setBusy] = useState<string | null>(null)
  const setLearning = async (machineId: string, mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE') => {
    setError(''); setBusy(machineId)
    try { await api.post(`/machines/${machineId}/learning-mode`, { mode }); onRefresh() }
    catch (e) { fail(e) } finally { setBusy(null) }
  }

  // Le sélecteur de société ne filtre pas `machines` côté front — le serveur
  // l'a déjà fait via `?companyId=`. On garde la liste telle quelle.
  /**
   * Comptes proposés comme destinataires.
   *
   * Filtrés sur la zone de la règle quand elle en a une — mais REPLI sur toute
   * la société si personne n'y est rattaché. Sans ce repli, une zone sans
   * personnel donnait une liste vide, et le bouton restait désactivé : la
   * cause exacte pour laquelle les niveaux ne se créaient pas.
   */
  const zoneMatched = ruleForm.zone
    ? staff.filter(u => (u.zone ?? '').toLowerCase().includes(ruleForm.zone.toLowerCase()))
    : staff
  const eligible = zoneMatched.length > 0 ? zoneMatched : staff

  /**
   * Noms des destinataires d'un niveau.
   *
   * `EscalationLevelUser` ne porte qu'un `userId` — la table n'a pas de
   * relation vers `User` (ni de clé étrangère). On résout donc depuis le
   * personnel DÉJÀ chargé pour cette page : une seule requête, pas de N+1, et
   * la liste est déjà scopée société.
   */
  const recipientNames = (level: { users?: any[] }): { shown: string[]; extra: number } => {
    const names = (level.users ?? []).map(u => {
      const id = u.userId ?? u.id
      return staff.find(p => p.id === id)?.name ?? 'compte supprimé'
    })
    return { shown: names.slice(0, 3), extra: Math.max(0, names.length - 3) }
  }

  const scopedMachines = machines
  const scopeLabel = companyName ? `Société : ${companyName}` : 'Aucune société sélectionnée'

  return (
    <div>
      <SectionHeader title="⚙️ Réglages" subtitle={scopeLabel} />

      {superAdmin && needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour consulter et modifier ses réglages.
            Sans sélection, vous voyez l'ensemble des sociétés.
          </div>
        </Card>
      )}

      {error && (
        <Card style={{ marginBottom: 14, borderColor: `${C.rd}40` }}>
          <div style={{ color: C.rd, fontSize: 13 }}>⚠️ {error}</div>
        </Card>
      )}

      {/* ══════════════ ESCALADE ══════════════ */}
      <Divider
        title="📢 ESCALADE"
        hint="Qui est prévenu, et dans quel ordre, quand une machine tombe. Chaque règle vise UNE machine ; les délais se comptent en minutes depuis l'ouverture du ticket. Ces règles sont propres à votre société."
      />

      {/*
        La couverture AVANT les règles, délibérément : ce qu'on doit voir en
        arrivant, ce n'est pas la liste de ce qui est configuré — c'est ce qui
        ne l'est pas. Une machine sans politique ne préviendra personne et ne
        produira aucune étiquette d'apprentissage.
      */}
      <div style={{ marginBottom: 16 }}>
        <EscalationCoverage selectedCompanyId={selectedCompanyId} />
      </div>

      {canEdit && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <Btn onClick={openCreateRule} color={C.gn} disabled={needsCompany}>
            + Ajouter une règle
          </Btn>
        </div>
      )}

      {loadingRules && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}
      {!loadingRules && rules.length === 0 && (
        <div style={{ color: C.td, fontSize: 13 }}>Aucune règle d'escalade configurée.</div>
      )}

      {rules.map(r => (
        <Card key={r.id} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ color: C.wh, fontWeight: 600 }}>{r.name}</span>
                {r.isDefault && <Badge text="PAR DÉFAUT" color={C.am} />}
                {!r.isActive && <Badge text="INACTIVE" color={C.rd} />}
                {/* Une règle sans niveau ne notifie personne : le dire ici
                    évite de croire l'escalade en place parce qu'elle existe. */}
                {(r.levels?.length ?? 0) === 0 && <Badge text="⚠️ AUCUN NIVEAU" color={C.rd} />}
              </div>
              <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>
                {r.zone ? `📍 ${r.zone}` : 'toutes zones'}
                {r.brand && ` · ${r.brand}`}
                {r.machineType && ` · ${r.machineType}`}
              </div>
            </div>
            {canEdit && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Btn onClick={() => openEditRule(r)} color={C.cy} variant="outline" size="sm">✏️ Modifier</Btn>
                <Btn onClick={() => removeRule(r.id)} color={C.rd} variant="ghost" size="sm">🗑️</Btn>
              </div>
            )}
          </div>

          {/* Échelle d'escalade — LECTURE SEULE. L'escalade est une séquence :
              l'afficher comme une liste ordonnée, plutôt qu'un compteur, dit
              qui est prévenu et dans quel ordre sans avoir à ouvrir la modale.
              L'édition reste dans « ✏️ Modifier ». */}
          {(r.levels?.length ?? 0) === 0 ? (
            <div style={{ marginTop: 8, paddingLeft: 10, borderLeft: `2px solid ${C.rd}40`, fontSize: 12, color: C.am }}>
              Aucun niveau configuré — <b style={{ color: C.t }}>✏️ Modifier</b> pour en ajouter.
              Cette règle peut correspondre à une machine, mais elle ne préviendra personne.
            </div>
          ) : (
            <div style={{ marginTop: 8, paddingLeft: 10, borderLeft: `2px solid ${C.b}` }}>
              {r.levels.map((lv, i) => {
                const { shown, extra } = recipientNames(lv)
                const last = i === r.levels.length - 1
                // Deux niveaux au même rang : l'ordre d'escalade est indéfini.
                // On le signale plutôt que de laisser croire à une séquence.
                const dupRank = r.levels.some((o, k) => k !== i && o.level === lv.level)
                return (
                  <div key={lv.id} style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '3px 0', fontSize: 12, flexWrap: 'wrap' }}>
                    <span style={{ color: C.td, fontFamily: 'monospace' }}>{last ? '└' : '├'}</span>
                    <Badge text={`N${lv.level}`} color={dupRank ? C.am : C.cy} />
                    <span style={{ color: C.t, minWidth: 96 }}>{delayLabel(lv.delayMinutes)}</span>
                    <span style={{ color: C.td }}>
                      👤 {shown.length > 0
                        ? <span style={{ color: C.t }}>{shown.join(', ')}{extra > 0 && ` +${extra}`}</span>
                        : <span style={{ color: C.am }}>personne</span>}
                    </span>
                    <span style={{ color: C.td }}>
                      {(lv.channels ?? []).length > 0
                        ? (lv.channels ?? []).map(channelLabel).join(' · ')
                        : <span style={{ color: C.am }}>aucun canal</span>}
                    </span>
                    {dupRank && <span style={{ color: C.am, fontSize: 11 }}>⚠️ rang en double</span>}
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      ))}

      {/* ══════════════ ARRÊTS PLANIFIÉS ══════════════ */}
      <Divider
        title="📅 ARRÊTS PLANIFIÉS"
        hint="Une machine à l'arrêt pour une maintenance prévue ne doit pas déclencher d'alerte. Déclarer la fenêtre ici évite ces fausses alertes — et évite qu'on prenne l'habitude de les ignorer."
      />

      {canEdit && (
        <div style={{ marginBottom: 14 }}>
          <Btn
            onClick={() => {
              setError('')
              setStopForm({
                machineId: scopedMachines[0]?.id ?? '', type: 'PREVENTIVE',
                description: '', startAt: '', endAt: '', createdBy: 'admin',
              })
              setStopOpen(true)
            }}
            color={C.gn}
            disabled={scopedMachines.length === 0}
          >
            + Planifier un arrêt
          </Btn>
          {scopedMachines.length === 0 && (
            <span style={{ color: C.td, fontSize: 12, marginLeft: 10 }}>
              Aucune machine à planifier.
            </span>
          )}
        </div>
      )}

      {plannedStops.length === 0 && (
        <div style={{ color: C.td, fontSize: 13 }}>Aucun arrêt planifié.</div>
      )}

      {plannedStops.map(ps => (
        <Card key={ps.id} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{ps.machine?.name ?? '—'}</div>
              <div style={{ color: C.td, fontSize: 12, marginTop: 2 }}>
                {STOP_TYPE_LABELS[ps.type] ?? ps.type}
                {ps.description && ` — ${ps.description}`}
              </div>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>
                {fmt(ps.startAt)} → {fmt(ps.endAt)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Badge
                text={new Date(ps.endAt) > new Date() ? 'Planifié' : 'Passé'}
                color={new Date(ps.endAt) > new Date() ? C.cy : C.td}
              />
              {canEdit && <Btn onClick={() => removeStop(ps)} color={C.rd} variant="ghost" size="sm">🗑️</Btn>}
            </div>
          </div>
        </Card>
      ))}

      {/* ══════════════ RÔLES & PERMISSIONS ══════════════ */}
      {/*
        Ici et non dans Personnel : Réglages CONFIGURE la société (escalade,
        arrêts, apprentissage), Personnel ASSIGNE. Définir ce que « Chef
        d'atelier » veut dire est une configuration ; dire que Karim en est un
        est une assignation. Le sélecteur de rôle reste donc dans Personnel.
      */}
      <Divider
        title="🔐 RÔLES & PERMISSIONS"
        hint="Un rôle est un nom et une liste de droits. Les droits eux-mêmes sont définis par le code — la base ne peut pas en inventer un que le serveur ne vérifie pas. Les cinq rôles fournis sont verrouillés 🔒 : dupliquez-en un pour créer le vôtre."
      />
      <RolesPermissionsSection currentUser={currentUser} selectedCompanyId={selectedCompanyId} />

      {/* ══════════════ APPRENTISSAGE ══════════════ */}
      <Divider
        title="🧠 APPRENTISSAGE"
        hint="Interrupteur allumé : la machine observe et n'alerte pas — le temps qu'elle apprenne son fonctionnement normal. Éteint : les seuils sont appliqués, les alertes partent et l'escalade se déclenche. Le réglage est propre à chaque machine, qui a son propre historique ; un réglage groupé viendra plus tard."
      />

      {scopedMachines.length === 0 && (
        <div style={{ color: C.td, fontSize: 13 }}>Aucune machine.</div>
      )}

      {scopedMachines.map(m => {
        const mode = m.learningMode ?? 'SHADOW'
        const learning = mode !== 'ACTIVE'
        return (
          <Card key={m.id} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ color: C.wh, fontWeight: 600 }}>{m.name}</div>
                <div style={{ color: C.td, fontSize: 11 }}>{m.zone || '—'}</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                {/* Le sous-mode n'a de sens que pendant l'apprentissage : on ne
                    l'affiche pas quand l'interrupteur est éteint. */}
                {learning && canEdit && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Btn
                      onClick={() => setLearning(m.id, 'SHADOW')}
                      color={C.cy} size="sm"
                      variant={mode === 'SHADOW' ? 'filled' : 'outline'}
                    >
                      👁️ Rodage
                    </Btn>
                    <Btn
                      onClick={() => setLearning(m.id, 'VALIDATION')}
                      color={C.am} size="sm"
                      variant={mode === 'VALIDATION' ? 'filled' : 'outline'}
                    >
                      🔍 Validation
                    </Btn>
                  </div>
                )}
                <Toggle
                  checked={learning}
                  disabled={!canEdit || busy === m.id}
                  onChange={next => setLearning(m.id, next ? 'SHADOW' : 'ACTIVE')}
                  label={learning ? 'Apprentissage en cours' : 'Alertes actives'}
                  hint={learning
                    ? (mode === 'VALIDATION' ? 'Alertes émises, à valider' : 'Observe seulement, aucune alerte')
                    : 'Seuils appliqués, escalade déclenchée'}
                />
              </div>
            </div>
          </Card>
        )
      })}

      {/* ---- Modales ---- */}
      <Modal
        title={editingRule ? `✏️ Modifier « ${editingRule.name} »` : "📢 Ajouter une règle d'escalade"}
        open={ruleOpen}
        onClose={() => { setRuleOpen(false); setEditingRule(null) }}
      >
        <Input label="Nom de la règle" value={ruleForm.name} onChange={v => setRuleForm({ ...ruleForm, name: v })} placeholder="Escalade Zone A — critique" required />
        {/*
          UNE MACHINE, OU DES CRITÈRES.
          Nommer la machine est le choix le plus fort : la règle passe avant
          toute correspondance par zone ou marque, qui sont des approximations.
          Les critères restent utiles pour couvrir un parc d'un seul geste.
        */}
        <Select
          label="Machine ciblée (prioritaire sur les critères)"
          value={ruleForm.machineId}
          onChange={v => setRuleForm({ ...ruleForm, machineId: v })}
          options={[
            { value: '', label: '— Aucune : appliquer les critères ci-dessous —' },
            ...scopedMachines.map(m => ({ value: m.id, label: `${m.name}${m.zone ? ` · ${m.zone}` : ''}` })),
          ]}
        />
        {ruleForm.machineId !== '' && (
          <div style={{ color: C.td, fontSize: 11, marginTop: -8, marginBottom: 10 }}>
            Les critères ci-dessous sont ignorés tant qu'une machine est désignée.
          </div>
        )}

        <div style={{
          display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12,
          opacity: ruleForm.machineId ? 0.45 : 1,
        }}>
          <Input label="Zone (vide = toutes)" value={ruleForm.zone} onChange={v => setRuleForm({ ...ruleForm, zone: v })} placeholder="Zone A" />
          <Input label="Marque (optionnel)" value={ruleForm.brand} onChange={v => setRuleForm({ ...ruleForm, brand: v })} placeholder="KOMAX" />
        </div>
        <Input label="Type de machine (optionnel)" value={ruleForm.machineType} onChange={v => setRuleForm({ ...ruleForm, machineType: v })} placeholder="Cut & Strip" />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.t, marginBottom: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={ruleForm.isDefault} onChange={e => setRuleForm({ ...ruleForm, isDefault: e.target.checked })} />
          Règle par défaut — utilisée quand aucune autre ne correspond
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.t, marginBottom: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={ruleForm.isActive} onChange={e => setRuleForm({ ...ruleForm, isActive: e.target.checked })} />
          Active — une règle inactive n'est jamais retenue
        </label>

        {/* ---- Niveaux : ici, pas sur un autre écran après création ---- */}
        <div style={{ borderTop: `1px solid ${C.b}`, paddingTop: 14, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 4 }}>
            <span style={{ color: C.cy, fontSize: 12, fontWeight: 700 }}>🎚️ NIVEAUX D'ESCALADE</span>
            <Btn onClick={addLevel} color={C.gn} variant="outline" size="sm">+ Niveau</Btn>
          </div>
          <div style={{ fontSize: 11, color: C.td, marginBottom: 10, lineHeight: 1.6 }}>
            Chaque niveau prévient ses destinataires, puis attend son délai avant de passer au
            suivant. Sans niveau, la règle correspond mais ne prévient personne.
          </div>

          {levels.length === 0 && (
            <div style={{ color: C.am, fontSize: 12, marginBottom: 10 }}>
              ⚠️ Aucun niveau — cette règle ne notifiera personne.
            </div>
          )}

          {levels.map((lv, i) => (
            <div key={i} style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <Badge text={`#${i + 1}`} color={C.cy} />
                <input
                  value={lv.name}
                  onChange={e => patchLevel(i, { name: e.target.value })}
                  placeholder={`Niveau ${i + 1}`}
                  style={{ flex: 1, background: C.s1, border: `1px solid ${C.b}`, borderRadius: 6, padding: '6px 10px', color: C.wh, fontSize: 13, outline: 'none' }}
                />
                <Btn onClick={() => removeLevel(i)} color={C.rd} variant="ghost" size="sm">✕</Btn>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: C.td }}>Escalader après</span>
                <input
                  type="number" min={1} value={lv.delayMinutes}
                  onChange={e => patchLevel(i, { delayMinutes: Math.max(1, Number(e.target.value) || 1) })}
                  style={{ width: 70, background: C.s1, border: `1px solid ${C.b}`, borderRadius: 6, padding: '5px 8px', color: C.wh, fontSize: 13, outline: 'none' }}
                />
                <span style={{ fontSize: 11, color: C.td }}>min · canaux :</span>
                {CHANNELS.map(ch => (
                  <Btn
                    key={ch} onClick={() => toggleChannel(i, ch)} size="sm"
                    color={lv.channels.includes(ch) ? C.cy : C.td}
                    variant={lv.channels.includes(ch) ? 'filled' : 'outline'}
                  >{ch}</Btn>
                ))}
              </div>

              <div style={{ fontSize: 11, color: C.td, marginBottom: 5 }}>
                Destinataires {lv.userIds.length > 0 && `(${lv.userIds.length})`}
              </div>
              {eligible.length === 0 ? (
                <div style={{ color: C.am, fontSize: 11 }}>
                  Aucun compte dans cette société — créez du personnel depuis la page Personnel.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {eligible.map(u => (
                    <Btn
                      key={u.id} onClick={() => toggleUser(i, u.id)} size="sm"
                      color={lv.userIds.includes(u.id) ? C.gn : C.td}
                      variant={lv.userIds.includes(u.id) ? 'filled' : 'outline'}
                    >{u.name}</Btn>
                  ))}
                </div>
              )}
              {lv.userIds.length === 0 && eligible.length > 0 && (
                <div style={{ color: C.am, fontSize: 11, marginTop: 5 }}>
                  ⚠️ Ce niveau ne préviendra personne.
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ fontSize: 11, color: C.td, marginBottom: 14, lineHeight: 1.6 }}>
          La règle appartient à la société affichée et n'en changera pas : ce champ n'est pas
          modifiable.
        </div>
        {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn onClick={() => { setRuleOpen(false); setEditingRule(null) }} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={saveRule} color={C.gn} disabled={!ruleForm.name.trim()}>
            {editingRule ? 'Enregistrer' : 'Créer'}
          </Btn>
        </div>
      </Modal>

      <Modal title="📅 Planifier un arrêt" open={stopOpen} onClose={() => setStopOpen(false)}>
        <Select
          label="Machine" value={stopForm.machineId} required
          onChange={v => setStopForm({ ...stopForm, machineId: v })}
          options={scopedMachines.map(m => ({ value: m.id, label: `${m.name}${m.zone ? ` (${m.zone})` : ''}` }))}
        />
        <Select
          label="Type" value={stopForm.type}
          onChange={v => setStopForm({ ...stopForm, type: v })}
          options={Object.entries(STOP_TYPE_LABELS).map(([v, l]) => ({ value: v, label: l }))}
        />
        <Input label="Description" value={stopForm.description} onChange={v => setStopForm({ ...stopForm, description: v })} placeholder="Calibration annuelle" />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Début" value={stopForm.startAt} onChange={v => setStopForm({ ...stopForm, startAt: v })} type="datetime-local" required />
          <Input label="Fin" value={stopForm.endAt} onChange={v => setStopForm({ ...stopForm, endAt: v })} type="datetime-local" required />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <Btn onClick={() => setStopOpen(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={createStop} color={C.gn} disabled={!stopForm.machineId || !stopForm.startAt || !stopForm.endAt}>Planifier</Btn>
        </div>
      </Modal>
    </div>
  )
}
