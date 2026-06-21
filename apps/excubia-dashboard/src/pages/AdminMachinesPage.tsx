import { useState } from 'react'
import { C, statusColor, sensorIcon } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { api } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { getSleepState } from '../utils/sleepState'
import type { Machine } from '../types/domain'

export function AdminMachinesPage({ machines, zones, onRefresh }: { machines: Machine[]; zones: string[]; onRefresh: () => void }) {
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
  const [form, setForm] = useState({ name: '', type: '', brand: '', zone: '', line: '', newZone: '' })

  const openAdd = () => { setForm({ name: '', type: '', brand: '', zone: '', line: '', newZone: '' }); setEditId(null); setModal(true) }
  const openEdit = (m: Machine) => { setForm({ name: m.name, type: m.type, brand: m.brand, zone: m.zone, line: m.line || '', newZone: '' }); setEditId(m.id); setModal(true) }

  const finalZone = form.newZone || form.zone
  const isValid = form.name && form.type && form.brand && finalZone

  const save = async () => {
    if (!isValid) return
    const data = { name: form.name, type: form.type, brand: form.brand, zone: finalZone, line: form.line }
    if (editId) { await api.put(`/machines/${editId}`, data) }
    else { await api.post('/machines', data) }
    setModal(false); onRefresh()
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
      <SectionHeader title="⚙️ Gestion des machines" subtitle={`${machines.length} machines • ${zones.length} zones`}
        action={<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, marginRight: 50 }}>
          <Btn onClick={openAdd} color={C.cy} variant="outline">+ Pré-configurer une machine</Btn>
          <div style={{ fontSize: 10, color: C.td }}>💡 Les machines s'ajoutent automatiquement via le Dashboard Jetson</div>
        </div>} />

      {zones.map(zone => {
        const zoneMachines = machines.filter(m => m.zone === zone)
        return (
          <div key={zone} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({zoneMachines.length} machines)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {zoneMachines.map(m => {
                const sleepState = getSleepState(m)
                const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[m.status] || C.td)
                const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
                return (
                <Card key={m.id} className={sleepClass} style={{ borderLeft: `3px solid ${sleepBorderColor}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                      <Badge text={m.status} color={statusColor[m.status] || C.td} />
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
                  {/* Jetson */}
                  {(m.config as any)?.jetsonIp ? (
                    <Badge text={`🖥️ Jetson ${(m.config as any).jetsonIp}`} color={C.cy} />
                  ) : (
                    <Badge text="⏳ En attente de Jetson" color={C.am} />
                  )}
                  {(m.config as any)?.sensors?.map((s: string) => (
                    <Badge key={s} text={sensorIcon[s.toUpperCase()] || s} color={C.td} />
                  ))}
                </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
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
      {machines.filter(m => !m.zone).length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>⚠️ Sans zone</div>
          {machines.filter(m => !m.zone).map(m => (
            <Card key={m.id}><div style={{ color: C.wh }}>{m.name} — <Btn onClick={() => openEdit(m)} color={C.am} variant="outline" size="sm">Assigner une zone</Btn></div></Card>
          ))}
        </div>
      )}
      {machines.length === 0 && <EmptyState icon="🏭" text="Aucune machine. Cliquez sur + Ajouter." />}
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

      <Modal title={editId ? 'Modifier la machine' : 'Ajouter une machine'} open={modal} onClose={() => setModal(false)}>
        <Input label="Nom de la machine" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="KOMAX Kappa 320 - L3" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })} placeholder="Cut & Strip" required />
          <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" required />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          {zones.length > 0 ? (
            <Select label="Zone" value={form.zone} onChange={v => setForm({ ...form, zone: v, newZone: '' })}
              options={zones.map(z => ({ value: z, label: `📍 ${z}` }))} required />
          ) : (
            <Input label="Zone" value={form.zone} onChange={v => setForm({ ...form, zone: v })} placeholder="Zone A" required />
          )}
          <Input label="Ou créer une nouvelle zone" value={form.newZone} onChange={v => setForm({ ...form, newZone: v })} placeholder="Zone C (nouveau)" />
        </div>
        <Input label="Ligne (optionnel)" value={form.line} onChange={v => setForm({ ...form, line: v })} placeholder="Ligne 3" />

        {!finalZone && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ La zone est obligatoire. Sélectionnez une zone existante ou créez-en une nouvelle.</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!isValid}>{editId ? 'Enregistrer' : 'Ajouter'}</Btn>
        </div>
      </Modal>
    </div>
  )
}
