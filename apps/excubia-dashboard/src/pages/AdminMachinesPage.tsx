import { useState } from 'react'
import { C, statusColor, statusLabel, sensorIcon } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { api, apiErrorMessage } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { getSleepState } from '../utils/sleepState'
import { isSuperAdmin } from '../utils/roles'
import type { CurrentUser, Machine, User, Zone } from '../types/domain'
import { displayState } from '../types/domain'

export function AdminMachinesPage({
  machines,
  zoneList,
  staff,
  currentUser,
  selectedCompanyId,
  onRefresh,
}: {
  machines: Machine[]
  zoneList: Zone[]
  staff: User[]
  currentUser: CurrentUser | null
  selectedCompanyId: string
  onRefresh: () => void
}) {
  const [modal, setModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [learningMachine, setLearningMachine] = useState<Machine | null>(null)
  const [learningStatus, setLearningStatus] = useState<any>(null)
  const [sleepModal, setSleepModal] = useState(false)
  const [sleepForm, setSleepForm] = useState({
    reason: '',
    durationMinutes: 60,
    autoWake: true,
  })

  const openLearning = async (m: Machine) => {
    setLearningMachine(m)
    try {
      const status = await api.get(`/machines/${m.id}/learning-status`)
      setLearningStatus(status)
    } catch {}
  }

  const setLearningMode = async (mode: string, durationDays?: number) => {
    if (!learningMachine) return
    await api.post(`/machines/${learningMachine.id}/learning-mode`, { mode, durationDays })
    const status = await api.get(`/machines/${learningMachine.id}/learning-status`)
    setLearningStatus(status)
    onRefresh()
  }

  const toggleSleep = async (sleep: boolean, opts?: { reason?: string; durationMinutes?: number; autoWake?: boolean }) => {
    if (!learningMachine) return
    await api.post(`/machines/${learningMachine.id}/sleep`, {
      sleep,
      reason: opts?.reason,
      durationMinutes: opts?.durationMinutes,
      autoWake: opts?.autoWake,
    })
    const status = await api.get(`/machines/${learningMachine.id}/learning-status`)
    setLearningStatus(status)
    setSleepModal(false)
    onRefresh()
  }

  const openSleepModal = () => {
    setSleepForm({ reason: '', durationMinutes: 60, autoWake: true })
    setSleepModal(true)
  }

  const confirmSleep = () => {
    if (!sleepForm.reason.trim()) return
    toggleSleep(true, {
      reason: sleepForm.reason,
      durationMinutes: sleepForm.durationMinutes,
      autoWake: sleepForm.autoWake,
    })
  }
  const [form, setForm] = useState({ name: '', type: '', brand: '', zoneId: '', line: '' })
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  // La création d'une machine ne produit plus d'identité à flasher : depuis le
  // lot flotte, ce qu'on grave sur un appareil appartient au boîtier. On
  // referme donc simplement la modale.
  const [createdMachine, setCreatedMachine] = useState<Machine | null>(null)

  const superAdmin = isSuperAdmin(currentUser)
  // Le serveur refusera (400) une création par un SUPER_ADMIN qui n'a désigné
  // aucune société — il n'en possède aucune par défaut.
  const needsCompany = superAdmin && !selectedCompanyId

  const openAdd = () => {
    setForm({ name: '', type: '', brand: '', zoneId: '', line: '' })
    setEditId(null); setFormError(''); setCreatedMachine(null); setModal(true)
  }
  const openEdit = (m: Machine) => {
    setForm({ name: m.name, type: m.type, brand: m.brand, zoneId: m.zoneId || '', line: m.line || '' })
    setEditId(m.id); setFormError(''); setCreatedMachine(null); setModal(true)
  }

  const isValid = !!form.name.trim()

  const save = async () => {
    if (!form.name.trim() || saving) return
    setSaving(true); setFormError('')
    try {
      if (editId) {
        // zoneId passe par l'endpoint dédié, qui garde Machine.zone (texte) en
        // phase avec la zone — l'escalade et les analytics lisent ce libellé.
        await api.put(`/machines/${editId}`, {
          name: form.name.trim(), type: form.type, brand: form.brand, line: form.line,
        })
        await api.put(`/machines/${editId}/zone`, { zoneId: form.zoneId || null })
        setModal(false)
        onRefresh()
      } else {
        const created = await api.post('/machines', {
          name: form.name.trim(),
          type: form.type,
          brand: form.brand,
          line: form.line,
          zoneId: form.zoneId || null,
          companyId: selectedCompanyId || undefined,
        })
        setCreatedMachine(created)
        onRefresh()
      }
    } catch (e) {
      setFormError(apiErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  // ---- Affectation zone / techniciens -------------------------------------
  const [assignMachine, setAssignMachine] = useState<Machine | null>(null)
  const [assignError, setAssignError] = useState('')

  const openAssign = (m: Machine) => { setAssignMachine(m); setAssignError('') }

  // Le dropdown ne propose que les zones de la société DE LA MACHINE : mettre
  // une machine dans la zone d'une autre usine est refusé en 400 côté serveur.
  const zonesForMachine = (m: Machine) =>
    zoneList.filter(z => !m.companyId || z.companyId === m.companyId)
  const staffForMachine = (m: Machine) =>
    staff.filter(u => u.role === 'TECHNICIAN' && (!m.companyId || !u.companyId || u.companyId === m.companyId))

  const setZone = async (m: Machine, zoneId: string) => {
    setAssignError('')
    try {
      await api.put(`/machines/${m.id}/zone`, { zoneId: zoneId || null })
      onRefresh()
      setAssignMachine({ ...m, zoneId: zoneId || null })
    } catch (e) { setAssignError(apiErrorMessage(e)) }
  }

  const toggleTechnician = async (m: Machine, userId: string, assigned: boolean) => {
    setAssignError('')
    try {
      if (assigned) await api.del(`/machines/${m.id}/technicians/${userId}`)
      else await api.post(`/machines/${m.id}/technicians/${userId}`)
      onRefresh()
      const fresh = await api.get(`/machines/${m.id}`)
      setAssignMachine(fresh)
    } catch (e) { setAssignError(apiErrorMessage(e)) }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (m: Machine) => {
    askPassword(
      '🗑️ Supprimer machine',
      `La machine "${m.name}" (${m.zone}) sera supprimée définitivement. Tous ses tickets, événements et configurations seront perdus.`,
      async () => {
        await api.del(`/machines/${m.id}`)
        onRefresh()
      }
    )
  }

  return (
    <div>
      <SectionHeader title="⚙️ Gestion des machines" subtitle={`${machines.length} machines • ${zoneList.length} zones`}
        action={<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, marginRight: 50 }}>
          <Btn onClick={openAdd} color={C.cy} variant="outline" disabled={needsCompany}>+ Créer une machine</Btn>
          <div style={{ fontSize: 10, color: C.td }}>💡 Le boîtier s'affecte depuis la page Flotte</div>
        </div>} />

      {needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour pouvoir créer une machine.
          </div>
        </Card>
      )}

      {zoneList.map(z => {
        const zoneMachines = machines.filter(m => m.zoneId === z.id)
        if (zoneMachines.length === 0) return null
        return (
          <div key={z.id} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {z.name}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({zoneMachines.length} machines)</span>
              {superAdmin && z.company && <Badge text={z.company.name} color={C.pu} />}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {zoneMachines.map(m => {
                const sleepState = getSleepState(m)
                const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[displayState(m)] || C.td)
                const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
                return (
                <Card key={m.id} className={sleepClass} style={{ borderLeft: `3px solid ${sleepBorderColor}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                      <Badge text={statusLabel[displayState(m)] ?? displayState(m)} color={statusColor[displayState(m)] || C.td} />
                      <div>
                        <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{m.name}</div>
                        <div style={{ color: C.td, fontSize: 12 }}>{m.brand} • {m.type} • Ligne: {m.line || '—'}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  {/* Mode d'apprentissage */}
                  {m.learningMode === 'SHADOW' && <Badge text="👁️ RODAGE" color={C.pu} />}
                  {m.learningMode === 'VALIDATION' && <Badge text="🔍 VALIDATION" color={C.am} />}
                  {m.learningMode === 'ACTIVE' && <Badge text="✅ ACTIF" color={C.gn} />}
                  {/* Sleep mode */}
                  {m.sleepMode && <Badge text="💤 SOMMEIL" color={C.td} />}
                  {/* Un boîtier est AFFECTÉ à la machine, ou aucun. L'IP décrit
                      le boîtier — elle n'a jamais décrit l'équipement. */}
                  {m.jetson ? (
                    <Badge text={`📡 ${m.jetson.label ?? 'Boîtier'}${m.jetson.lastKnownIp ? ' • ' + m.jetson.lastKnownIp : ''}`} color={C.cy} />
                  ) : (
                    <Badge text="📡 Aucun boîtier affecté" color={C.am} />
                  )}
                  {m.technicians?.length ? (
                    <Badge text={`👤 ${m.technicians.length} tech.`} color={C.gn} />
                  ) : null}
                  {(m.config as any)?.sensors?.map((s: string) => (
                    <Badge key={s} text={sensorIcon[s.toUpperCase()] || s} color={C.td} />
                  ))}
                </div>
                {m.jetson && (
                  <div style={{ marginTop: 4, fontSize: 10, color: C.td, letterSpacing: 0.4 }}>
                    boîtier <code style={{ color: C.t }}>{m.jetson.matricule}</code>
                  </div>
                )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Btn onClick={() => openAssign(m)} color={C.gn} variant="outline" size="sm">📍 Zone & techniciens</Btn>
                      <Btn onClick={() => openLearning(m)} color={C.pu} variant="outline" size="sm">👁️ Apprentissage</Btn>
                      <Btn onClick={() => openEdit(m)} color={C.cy} variant="outline" size="sm">Modifier</Btn>
                      <Btn onClick={() => remove(m)} color={C.rd} variant="ghost" size="sm">🗑️ Supprimer</Btn>
                    </div>
                  </div>
                </Card>
                )
              })}
            </div>
          </div>
        )
      })}
      {machines.filter(m => !m.zoneId).length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>⚠️ Machines non assignées à une zone</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {machines.filter(m => !m.zoneId).map(m => (
              <Card key={m.id} style={{ borderLeft: `3px solid ${C.am}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{m.name}</div>
                    <div style={{ color: C.td, fontSize: 12 }}>
                      {m.brand || '—'} • {m.type || '—'}
                      {m.jetson && <> • boîtier <code style={{ color: C.t }}>{m.jetson.matricule}</code></>}
                    </div>
                    {!m.jetson && <div style={{ marginTop: 4 }}><Badge text="📡 Aucun boîtier affecté" color={C.am} /></div>}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Btn onClick={() => openAssign(m)} color={C.am} variant="outline" size="sm">📍 Assigner une zone</Btn>
                    <Btn onClick={() => remove(m)} color={C.rd} variant="ghost" size="sm">🗑️</Btn>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
      {machines.length === 0 && <EmptyState icon="🏭" text="Aucune machine. Cliquez sur + Créer une machine." />}

      {/* Modal Zone & techniciens */}
      {assignMachine && (
        <Modal title={`📍 ${assignMachine.name}`} open={!!assignMachine} onClose={() => setAssignMachine(null)} width={560}>
          {assignError && <div style={{ color: C.rd, fontSize: 12, marginBottom: 12 }}>⚠️ {assignError}</div>}

          <Select
            label="Zone"
            value={assignMachine.zoneId || ''}
            onChange={v => setZone(assignMachine, v)}
            options={[
              { value: '', label: '— Non assignée —' },
              ...zonesForMachine(assignMachine).map(z => ({ value: z.id, label: z.name })),
            ]}
          />
          <div style={{ fontSize: 11, color: C.td, marginTop: -8, marginBottom: 16 }}>
            Seules les zones de la société de cette machine sont proposées.
          </div>

          <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>👤 Techniciens assignés</div>
          {staffForMachine(assignMachine).length === 0 && (
            <div style={{ color: C.td, fontSize: 12, marginBottom: 12 }}>
              Aucun technicien dans cette société — créez-en un depuis la page Personnel.
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
            {staffForMachine(assignMachine).map(u => {
              const assigned = !!assignMachine.technicians?.some(t => t.technician.id === u.id)
              return (
                <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.s2, borderRadius: 8, padding: '8px 12px' }}>
                  <div>
                    <span style={{ color: C.wh, fontSize: 13 }}>{u.name}</span>
                    <span style={{ color: C.td, fontSize: 11, marginLeft: 8 }}>{u.email}</span>
                  </div>
                  <Btn
                    onClick={() => toggleTechnician(assignMachine, u.id, assigned)}
                    color={assigned ? C.rd : C.gn}
                    variant={assigned ? 'ghost' : 'outline'}
                    size="sm"
                  >
                    {assigned ? 'Retirer' : 'Assigner'}
                  </Btn>
                </div>
              )
            })}
          </div>
          <Btn onClick={() => setAssignMachine(null)} color={C.td} variant="outline">Fermer</Btn>
        </Modal>
      )}
      {/* Modal Sleep — choix durée (z-index custom pour passer devant le modal Apprentissage) */}
      {sleepModal && learningMachine && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setSleepModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: C.s1, border: `1px solid ${C.am}40`, borderRadius: 14, width: 520, maxWidth: '90vw', maxHeight: '90vh', overflowY: 'auto', padding: 24, boxShadow: `0 20px 60px rgba(251,191,36,0.2)` }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>💤 Endormir {learningMachine.name}</div>
              <button onClick={() => setSleepModal(false)} style={{ background: 'none', border: 'none', color: C.td, cursor: 'pointer', fontSize: 18 }}>✕</button>
            </div>

            <div style={{ background: C.s2, borderRadius: 10, padding: 14, marginBottom: 14, borderLeft: `3px solid ${C.am}` }}>
              <div style={{ color: C.am, fontSize: 12, fontWeight: 700, marginBottom: 4 }}>⚠️ Mode sommeil</div>
              <div style={{ color: C.t, fontSize: 12, lineHeight: 1.5 }}>
                Pendant le sommeil, aucune alerte n'est créée et le modèle d'apprentissage n'est pas pollué. Idéal pour les maintenances lourdes.
              </div>
            </div>

            <Input label="Raison du sommeil *" value={sleepForm.reason} onChange={v => setSleepForm({ ...sleepForm, reason: v })} placeholder="Maintenance lourde, démontage moteur..." required />

            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>⏱️ DURÉE PRÉVUE</label>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {[
                  { value: 30, label: '30 min' },
                  { value: 60, label: '1 h' },
                  { value: 120, label: '2 h' },
                  { value: 240, label: '4 h' },
                  { value: 480, label: '8 h' },
                  { value: 0, label: '∞ Manuel' },
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setSleepForm({ ...sleepForm, durationMinutes: opt.value })}
                    style={{
                      padding: '8px 14px',
                      background: sleepForm.durationMinutes === opt.value ? C.am : C.s2,
                      color: sleepForm.durationMinutes === opt.value ? '#000' : C.t,
                      border: `1px solid ${sleepForm.durationMinutes === opt.value ? C.am : C.b}`,
                      borderRadius: 6,
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {sleepForm.durationMinutes === 0 && (
                <div style={{ color: C.rd, fontSize: 11, marginTop: 6, fontStyle: 'italic' }}>
                  ⚠️ Mode manuel — vous devrez réveiller manuellement (alerte critique après 24h)
                </div>
              )}
            </div>

            <div style={{ marginTop: 14 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={sleepForm.autoWake}
                  onChange={e => setSleepForm({ ...sleepForm, autoWake: e.target.checked })}
                  style={{ width: 16, height: 16 }}
                />
                <span style={{ color: C.wh, fontSize: 13 }}>🔄 Réveil automatique si activité détectée</span>
              </label>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4, marginLeft: 24 }}>
                Si un capteur reprend une activité significative, Excubia désactive automatiquement le mode sommeil.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
              <Btn onClick={() => setSleepModal(false)} color={C.td} variant="outline">Annuler</Btn>
              <Btn onClick={confirmSleep} color={C.am} disabled={!sleepForm.reason.trim()}>💤 Endormir</Btn>
            </div>
          </div>
        </div>
      )}

      {/* Modal Apprentissage */}
      {learningMachine && learningStatus && (
        <Modal title={`👁️ Apprentissage — ${learningMachine.name}`} open={!!learningMachine} onClose={() => { setLearningMachine(null); setLearningStatus(null) }} width={680}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            
            {/* Mode actuel */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <div style={{ color: C.td, fontSize: 11, fontWeight: 600, letterSpacing: 1 }}>MODE ACTUEL</div>
                  <div style={{ color: learningStatus.mode === 'SHADOW' ? C.pu : learningStatus.mode === 'VALIDATION' ? C.am : C.gn, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                    {learningStatus.mode === 'SHADOW' && '👁️ RODAGE SILENCIEUX'}
                    {learningStatus.mode === 'VALIDATION' && '🔍 VALIDATION HUMAINE'}
                    {learningStatus.mode === 'ACTIVE' && '✅ MODE ACTIF'}
                  </div>
                </div>
                {learningStatus.mode === 'SHADOW' && (
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ color: C.cy, fontSize: 28, fontWeight: 800 }}>{learningStatus.progress}%</div>
                    <div style={{ color: C.td, fontSize: 10 }}>{learningStatus.daysRemaining}j restants</div>
                  </div>
                )}
              </div>

              {learningStatus.mode === 'SHADOW' && (
                <>
                  {/* Barre progression */}
                  <div style={{ height: 8, background: C.s3, borderRadius: 4, overflow: 'hidden', marginBottom: 12 }}>
                    <div style={{ height: '100%', width: `${learningStatus.progress}%`, background: `linear-gradient(90deg, ${C.pu}, ${C.cy})`, transition: 'width 0.5s' }} />
                  </div>
                  
                  {/* Stats */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.cy, fontSize: 18, fontWeight: 700 }}>{learningStatus.eventsObserved}</div>
                      <div style={{ color: C.td, fontSize: 10 }}>ÉVÉNEMENTS OBSERVÉS</div>
                    </div>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.gn, fontSize: 18, fontWeight: 700 }}>{learningStatus.cyclesObserved}</div>
                      <div style={{ color: C.td, fontSize: 10 }}>CYCLES COMPLETS</div>
                    </div>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.am, fontSize: 18, fontWeight: 700 }}>{learningStatus.durationDays}j</div>
                      <div style={{ color: C.td, fontSize: 10 }}>DURÉE TOTALE</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Description du mode */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 14, borderLeft: `3px solid ${C.cy}` }}>
              <div style={{ color: C.t, fontSize: 12, lineHeight: 1.6 }}>
                {learningStatus.mode === 'SHADOW' && (
                  <>
                    <strong style={{ color: C.pu }}>👁️ Phase d'observation silencieuse.</strong><br/>
                    Excubia collecte les données capteurs sans déclencher d'alertes. La machine apprend sa normalité (cycles, variations, patterns horaires). Aucun ticket créé, aucune notification envoyée.
                  </>
                )}
                {learningStatus.mode === 'VALIDATION' && (
                  <>
                    <strong style={{ color: C.am }}>🔍 Phase de validation par l'humain.</strong><br/>
                    Les alertes sont générées mais marquées "en attente". Un technicien valide chaque alerte (vraie panne / faux positif). Cela crée un dataset étiqueté de qualité.
                  </>
                )}
                {learningStatus.mode === 'ACTIVE' && (
                  <>
                    <strong style={{ color: C.gn }}>✅ Mode opérationnel complet.</strong><br/>
                    La machine est en surveillance active. Toutes les alertes déclenchent l'escalade automatique selon les règles configurées.
                  </>
                )}
              </div>
            </div>

            {/* Sleep mode */}
            <div style={{ background: learningStatus.sleepMode ? C.am + '15' : C.s2, borderRadius: 10, padding: 14, border: learningStatus.sleepMode ? `1px solid ${C.am}40` : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ color: learningStatus.sleepMode ? C.am : C.wh, fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                    💤 Mode sommeil {learningStatus.sleepMode && '— ACTIF'}
                  </div>
                  
                  {!learningStatus.sleepMode && (
                    <div style={{ color: C.td, fontSize: 11 }}>
                      Activez pendant les maintenances lourdes pour ne pas polluer le modèle d'apprentissage.
                    </div>
                  )}

                  {learningStatus.sleepMode && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ color: C.t, fontSize: 12 }}>
                        📝 <strong>{learningStatus.sleepReason || 'Maintenance'}</strong>
                      </div>
                      <div style={{ color: C.td, fontSize: 11 }}>
                        🕐 Début : {new Date(learningStatus.sleepStartedAt).toLocaleString('fr-FR')}
                      </div>
                      {learningStatus.sleepExpectedEndAt ? (
                        <>
                          <div style={{ color: C.td, fontSize: 11 }}>
                            ⏰ Fin prévue : {new Date(learningStatus.sleepExpectedEndAt).toLocaleString('fr-FR')}
                          </div>
                          {(() => {
                            const remainingMs = new Date(learningStatus.sleepExpectedEndAt).getTime() - Date.now()
                            const remainingMin = Math.round(remainingMs / 60000)
                            if (remainingMin > 0) {
                              const h = Math.floor(remainingMin / 60)
                              const m = remainingMin % 60
                              return <div style={{ color: C.cy, fontSize: 12, fontWeight: 600 }}>⏳ Reste : {h > 0 ? `${h}h ` : ''}{m}min</div>
                            } else {
                              return <div style={{ color: C.rd, fontSize: 12, fontWeight: 700 }}>⚠️ Sleep DÉPASSÉ depuis {Math.abs(remainingMin)} min — pensez à réveiller</div>
                            }
                          })()}
                        </>
                      ) : (
                        <div style={{ color: C.rd, fontSize: 11, fontStyle: 'italic' }}>
                          ∞ Mode manuel sans durée — réveil obligatoirement manuel
                        </div>
                      )}
                      <div style={{ color: C.td, fontSize: 11 }}>
                        🔄 Réveil auto si activité : {learningStatus.sleepAutoWake ? '✅ activé' : '❌ désactivé'}
                      </div>
                    </div>
                  )}
                </div>
                <Btn 
                  onClick={() => learningStatus.sleepMode ? toggleSleep(false) : openSleepModal()} 
                  color={learningStatus.sleepMode ? C.am : C.td} 
                  variant="outline" 
                  size="sm"
                >
                  {learningStatus.sleepMode ? '⏰ Réveiller' : '💤 Endormir'}
                </Btn>
              </div>
            </div>

            {/* Actions changement de mode */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 14 }}>
              <div style={{ color: C.td, fontSize: 11, fontWeight: 600, letterSpacing: 1, marginBottom: 10 }}>CHANGER DE MODE</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {learningStatus.mode !== 'SHADOW' && (
                  <Btn onClick={() => { 
                    const days = parseInt(prompt('Durée du rodage en jours ?', '30') || '30')
                    if (days > 0) setLearningMode('SHADOW', days)
                  }} color={C.pu} variant="outline" size="sm">👁️ Repasser en RODAGE</Btn>
                )}
                {learningStatus.mode === 'SHADOW' && (
                  <Btn onClick={() => setLearningMode('VALIDATION', 7)} color={C.am} variant="outline" size="sm" disabled={!learningStatus.ready}>
                    🔍 Passer en VALIDATION (7j)
                  </Btn>
                )}
                {learningStatus.mode === 'VALIDATION' && (
                  <Btn onClick={() => setLearningMode('ACTIVE')} color={C.gn} variant="outline" size="sm">
                    ✅ Activer la surveillance
                  </Btn>
                )}
                {learningStatus.mode === 'SHADOW' && (
                  <Btn onClick={() => { if (confirm('Forcer le mode ACTIF maintenant ? Le rodage sera abandonné.')) setLearningMode('ACTIVE') }} color={C.rd} variant="outline" size="sm">
                    ⚡ Forcer ACTIF (skip rodage)
                  </Btn>
                )}
              </div>
              {learningStatus.mode === 'SHADOW' && !learningStatus.ready && (
                <div style={{ color: C.am, fontSize: 11, marginTop: 8 }}>
                  ⏳ Le passage en VALIDATION sera disponible quand le rodage sera terminé ({learningStatus.daysRemaining}j restants)
                </div>
              )}
            </div>

          </div>
        </Modal>
      )}

      <Modal
        title={createdMachine ? '✅ Machine créée' : editId ? 'Modifier la machine' : '🏭 Créer une machine'}
        open={modal}
        onClose={() => setModal(false)}
      >
        {createdMachine ? (
          <div>
            <div style={{ color: C.t, fontSize: 13, marginBottom: 14 }}>
              <b style={{ color: C.wh }}>{createdMachine.name}</b> a été créée. Aucun boîtier ne la
              surveille encore.
            </div>
            <div style={{ background: C.s2, borderRadius: 10, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: C.t, lineHeight: 1.6 }}>
                📡 Rendez-vous sur la page <b style={{ color: C.cy }}>Flotte</b> pour lui affecter un
                boîtier disponible.
              </div>
              <div style={{ fontSize: 11, color: C.td, marginTop: 8 }}>
                Créer une machine ne produit plus d'identité à flasher : ce qu'on grave appartient
                au boîtier, qui peut ensuite passer d'une machine à l'autre sans être retouché.
              </div>
            </div>
            <Btn onClick={() => setModal(false)} color={C.gn}>Terminé</Btn>
          </div>
        ) : (
          <>
            <Input label="Nom de la machine" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="KOMAX Kappa 320 - L3" required />
            <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
              <Input label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })} placeholder="Cut & Strip" />
              <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" />
            </div>
            {/* Liste scopée à la société : le serveur refuse (400) une zone
                appartenant à une autre usine. */}
            <Select
              label="Zone (optionnel)"
              value={form.zoneId}
              onChange={v => setForm({ ...form, zoneId: v })}
              options={[
                { value: '', label: '— Non assignée —' },
                ...zoneList.map(z => ({ value: z.id, label: `📍 ${z.name}` })),
              ]}
            />
            <Input label="Ligne (optionnel)" value={form.line} onChange={v => setForm({ ...form, line: v })} placeholder="Ligne 3" />

            {formError && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {formError}</div>}
            {!editId && (
              <div style={{ color: C.td, fontSize: 11, marginBottom: 10 }}>
                Le matricule est généré par le serveur et affiché après création.
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
              <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
              <Btn onClick={save} color={C.gn} disabled={!isValid || saving}>
                {saving ? '…' : editId ? 'Enregistrer' : 'Créer'}
              </Btn>
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
