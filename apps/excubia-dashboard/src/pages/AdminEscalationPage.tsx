import { useState } from 'react'
import { C, priorityColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { MultiSelect } from '../components/ui/MultiSelect'
import { SectionHeader } from '../components/ui/SectionHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { api } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import type { EscalationRule, Machine, User } from '../types/domain'

export function AdminEscalationPage({ rules, users, machines, zones, onRefresh }: {
  rules: EscalationRule[]; users: User[]; machines: Machine[]; zones: string[]; onRefresh: () => void
}) {
  const { askPassword } = useConfirmPassword()
  const [editLevelId, setEditLevelId] = useState<string | null>(null)
  const [editLevelForm, setEditLevelForm] = useState<any>({})
  const [editRuleId, setEditRuleId] = useState<string | null>(null)
  const [editRuleForm, setEditRuleForm] = useState<any>({})

  const openEditLevel = (level: any) => {
    setEditLevelId(level.id)
    setEditLevelForm({
      name: level.name,
      level: level.level,
      delayMinutes: level.delayMinutes,
      channels: level.channels || ['push'],
      userIds: level.users?.map((lu: any) => lu.userId) || []
    })
  }

  const saveLevel = async () => {
    if (!editLevelId) return
    await api.put(`/escalation/levels/${editLevelId}`, editLevelForm)
    setEditLevelId(null)
    onRefresh()
  }

  const openEditRule = (rule: any) => {
    setEditRuleId(rule.id)
    setEditRuleForm({
      name: rule.name,
      zone: rule.zone || '',
      machineType: rule.machineType || '',
      brand: rule.brand || '',
      priority: rule.priority || '',
      isDefault: rule.isDefault || false
    })
  }

  const saveRule = async () => {
    if (!editRuleId) return
    await api.put(`/escalation/rules/${editRuleId}`, editRuleForm)
    setEditRuleId(null)
    onRefresh()
  }
  const deleteRule = (rule: EscalationRule) => {
    askPassword(
      '🗑️ Supprimer la règle',
      `La règle "${rule.name}" et tous ses niveaux seront supprimés définitivement.`,
      async () => {
        await api.del(`/escalation/rules/${rule.id}`)
        onRefresh()
      }
    )
  }
  const deleteLevel = (level: any, ruleName: string) => {
    askPassword(
      '🗑️ Supprimer le niveau',
      `Le niveau ${level.level} "${level.name}" de la règle "${ruleName}" sera supprimé.`,
      async () => {
        await api.del(`/escalation/levels/${level.id}`)
        onRefresh()
      }
    )
  }
  const [ruleModal, setRuleModal] = useState(false)
  const [levelModal, setLevelModal] = useState(false)
  const [selectedRuleId, setSelectedRuleId] = useState('')
  const [selectedRuleZone, setSelectedRuleZone] = useState('')
  const [ruleForm, setRuleForm] = useState({ name: '', zone: '', machineType: '', brand: '', priority: '', isDefault: false })
  const [levelForm, setLevelForm] = useState({ name: '', level: 1, delayMinutes: 10, channels: ['push'], userIds: [] as string[] })

  // Quand la zone change dans le formulaire de règle, auto-fill le nom
  const updateRuleZone = (zone: string) => {
    const zoneMachines = machines.filter(m => m.zone === zone)
    const brands = [...new Set(zoneMachines.map(m => m.brand))]
    setRuleForm(prev => ({
      ...prev, zone,
      name: prev.name || `Escalade ${zone}`,
      brand: brands.length === 1 ? brands[0] : prev.brand
    }))
  }

  const createRule = async () => {
    if (!ruleForm.name || (!ruleForm.zone && !ruleForm.isDefault)) return
    await api.post('/escalation/rules', {
      ...ruleForm,
      priority: ruleForm.priority || undefined,
      machineType: ruleForm.machineType || undefined,
      brand: ruleForm.brand || undefined,
    })
    setRuleModal(false); onRefresh()
  }

  const openLevelModal = (ruleId: string, ruleZone: string, currentLevels: number) => {
    setSelectedRuleId(ruleId)
    setSelectedRuleZone(ruleZone)
    setLevelForm({ name: '', level: currentLevels + 1, delayMinutes: 10, channels: ['push'], userIds: [] })
    setLevelModal(true)
  }

  const addLevel = async () => {
    if (!levelForm.name || !selectedRuleId || levelForm.userIds.length === 0) return
    await api.post('/escalation/levels', { ...levelForm, ruleId: selectedRuleId })
    setLevelModal(false); onRefresh()
  }

  const toggleChannel = (ch: string) => {
    setLevelForm(prev => ({
      ...prev,
      channels: prev.channels.includes(ch) ? prev.channels.filter(c => c !== ch) : [...prev.channels, ch]
    }))
  }

  // Utilisateurs filtrés par la zone de la règle
   const zoneUsers = selectedRuleZone ? users.filter(u => u.zone?.includes(selectedRuleZone)) : users
  // Machines de la zone sélectionnée
  const zoneMachines = ruleForm.zone ? machines.filter(m => m.zone === ruleForm.zone) : machines

  return (
    <div>
      <SectionHeader title="📢 Règles d'escalade" subtitle="Définir l'escalade par zone et par machine"
         action={<div style={{ marginRight: 50 }}><Btn onClick={() => { setRuleForm({ name: '', zone: '', machineType: '', brand: '', priority: '', isDefault: false }); setRuleModal(true) }} color={C.gn}>+ Nouvelle règle</Btn></div>} />

      {/* Info box */}
      <Card style={{ marginBottom: 20, borderLeft: `3px solid ${C.cy}`, padding: 14 }}>
        <div style={{ fontSize: 13, color: C.t }}>
          <strong style={{ color: C.wh }}>Comment ça marche :</strong> Créez d'abord vos machines avec leurs zones → puis vos utilisateurs par zone → puis les règles d'escalade. Chaque règle est liée à une zone. Les utilisateurs notifiés sont ceux de cette zone.
        </div>
      </Card>

      {/* Rules grouped by zone */}
      {zones.map(zone => {
        const zoneRules = rules.filter(r => r.zone === zone)
        if (zoneRules.length === 0) return null
        return (
          <div key={zone} style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({machines.filter(m => m.zone === zone).length} machines • {users.filter(u => u.zone === zone).length} personnes)</span>
            </div>
            {zoneRules.map(rule => (
              <Card key={rule.id} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{rule.name}</div>
                    <div style={{ color: C.td, fontSize: 12, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {rule.brand && <Badge text={rule.brand} color={C.pu} />}
                      {rule.machineType && <Badge text={rule.machineType} color={C.am} />}
                      {rule.priority && <Badge text={`Priorité: ${rule.priority}`} color={priorityColor[rule.priority] || C.td} />}
                      {rule.isDefault && <Badge text="Par défaut" color={C.gn} />}
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                      {machines.filter(m => (rule.zone && m.zone === rule.zone) && (!rule.brand || m.brand === rule.brand) && (!rule.machineType || m.type === rule.machineType))
                        .map(m => <Badge key={m.id} text={`🏭 ${m.name}`} color={C.td} />)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Btn onClick={() => openLevelModal(rule.id, rule.zone || '', rule.levels?.length || 0)}
                      color={C.cy} variant="outline" size="sm">+ Niveau</Btn>
                    <button onClick={() => openEditRule(rule)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Modifier la règle">✏️</button>
                    <button onClick={() => deleteRule(rule)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer la règle">🗑️</button>
                  </div>
                </div>
                {/* Levels visualization */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {rule.levels?.sort((a, b) => a.level - b.level).map((level, idx) => (
                    <div key={level.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, padding: '10px 14px', background: C.s2, borderRadius: 8, borderLeft: `3px solid ${C.cy}` }}>
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.cy + '20', color: C.cy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>{level.level}</div>
                         <div style={{ flex: 1 }}>
                          <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{level.name}</div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                            {level.users?.map((lu: any) => {
                              const user = users.find(u => u.id === lu.userId)
                              return user ? <Badge key={lu.id} text={`👤 ${user.name} (${user.role})`} color={user.role === 'TECHNICIAN' ? C.gn : user.role === 'CONTROLLER' ? C.cy : user.role === 'SUPERVISOR' ? C.am : C.rd} /> : null
                            })}
                            {(!level.users || level.users.length === 0) && <span style={{ color: C.td, fontSize: 11 }}>Aucune personne assignée</span>}
                          </div>
                          <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>⏱️ Délai: {level.delayMinutes} min avant escalade</div>
                        </div>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          {level.channels?.map(ch => <Badge key={ch} text={ch} color={ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd} />)}
                          <button onClick={() => openEditLevel(level)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11, marginLeft: 4 }} title="Modifier ce niveau">✏️</button>
                          <button onClick={() => deleteLevel(level, rule.name)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11 }} title="Supprimer ce niveau">🗑️</button>
                        </div>
                      </div>
                      {idx < (rule.levels?.length || 0) - 1 && <div style={{ color: C.td, fontSize: 20 }}>↓</div>}
                    </div>
                  ))}
                  {(!rule.levels || rule.levels.length === 0) && (
                    <div style={{ padding: 14, background: C.s2, borderRadius: 8, color: C.td, fontSize: 12, textAlign: 'center' }}>
                      Aucun niveau. Ajoutez des niveaux pour activer l'escalade.
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )
      })}

      {/* Default rules (no zone) */}
      {rules.filter(r => !r.zone && r.isDefault).length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ color: C.gn, fontSize: 14, fontWeight: 700, marginBottom: 12 }}>🌐 Règles par défaut (toutes zones)</div>
          {rules.filter(r => !r.zone && r.isDefault).map(rule => (
            <Card key={rule.id} style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{rule.name}</div>
                  <div style={{ color: C.td, fontSize: 12, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {rule.brand && <Badge text={rule.brand} color={C.pu} />}
                    {rule.machineType && <Badge text={rule.machineType} color={C.am} />}
                    {rule.priority && <Badge text={`Priorité: ${rule.priority}`} color={priorityColor[rule.priority] || C.td} />}
                    <Badge text="Par défaut" color={C.gn} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <Btn onClick={() => openLevelModal(rule.id, '', rule.levels?.length || 0)} color={C.cy} variant="outline" size="sm">+ Niveau</Btn>
                  <button onClick={() => openEditRule(rule)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Modifier la règle">✏️</button>
                  <button onClick={() => deleteRule(rule)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer la règle">🗑️</button>
                </div>
              </div>
              {/* Levels visualization */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {rule.levels?.sort((a, b) => a.level - b.level).map((level, idx) => (
                  <div key={level.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, padding: '10px 14px', background: C.s2, borderRadius: 8, borderLeft: `3px solid ${C.cy}` }}>
                      <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.cy + '20', color: C.cy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>{level.level}</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{level.name}</div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                          {level.users?.map((lu: any) => {
                            const user = users.find(u => u.id === lu.userId)
                            return user ? <Badge key={lu.id} text={`👤 ${user.name} (${user.role})`} color={user.role === 'TECHNICIAN' ? C.gn : user.role === 'CONTROLLER' ? C.cy : user.role === 'SUPERVISOR' ? C.am : C.rd} /> : null
                          })}
                          {(!level.users || level.users.length === 0) && <span style={{ color: C.td, fontSize: 11 }}>Aucune personne assignée</span>}
                        </div>
                        <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>⏱️ Délai: {level.delayMinutes} min avant escalade</div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        {level.channels?.map(ch => <Badge key={ch} text={ch} color={ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd} />)}
                        <button onClick={() => openEditLevel(level)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11, marginLeft: 4 }} title="Modifier ce niveau">✏️</button>
                        <button onClick={() => deleteLevel(level, rule.name)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11 }} title="Supprimer ce niveau">🗑️</button>
                      </div>
                    </div>
                    {idx < (rule.levels?.length || 0) - 1 && <div style={{ color: C.td, fontSize: 20 }}>↓</div>}
                  </div>
                ))}
                {(!rule.levels || rule.levels.length === 0) && (
                  <div style={{ padding: 14, background: C.s2, borderRadius: 8, color: C.td, fontSize: 12, textAlign: 'center' }}>
                    Aucun niveau. Ajoutez des niveaux pour activer l'escalade.
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {/* Modal édition règle */}
      {editRuleId && (
        <Modal title="Modifier la règle" open={!!editRuleId} onClose={() => setEditRuleId(null)} width={520}>
          <Input label="Nom de la règle" value={editRuleForm.name} onChange={v => setEditRuleForm({ ...editRuleForm, name: v })} />
          <Select label="Zone" value={editRuleForm.zone} onChange={v => setEditRuleForm({ ...editRuleForm, zone: v })}
            options={[{ value: '', label: '— Par défaut (toutes zones) —' }, ...zones.map(z => ({ value: z, label: z }))]} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input label="Marque" value={editRuleForm.brand} onChange={v => setEditRuleForm({ ...editRuleForm, brand: v })} placeholder="KOMAX" />
            <Input label="Type machine" value={editRuleForm.machineType} onChange={v => setEditRuleForm({ ...editRuleForm, machineType: v })} placeholder="Kappa 320" />
          </div>
          <Select label="Priorité" value={editRuleForm.priority} onChange={v => setEditRuleForm({ ...editRuleForm, priority: v })}
            options={[{ value: '', label: 'Aucune' }, { value: 'LOW', label: 'Faible' }, { value: 'MEDIUM', label: 'Moyenne' }, { value: 'HIGH', label: 'Haute' }, { value: 'CRITICAL', label: 'Critique' }]} />
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: C.t, fontSize: 13, marginTop: 8 }}>
            <input type="checkbox" checked={editRuleForm.isDefault} onChange={e => setEditRuleForm({ ...editRuleForm, isDefault: e.target.checked })} />
            Règle par défaut
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
            <Btn onClick={() => setEditRuleId(null)} color={C.td} variant="outline">Annuler</Btn>
            <Btn onClick={saveRule} color={C.gn}>💾 Enregistrer</Btn>
          </div>
        </Modal>
      )}

      {/* Modal édition niveau */}
      {editLevelId && (
        <Modal title="Modifier le niveau" open={!!editLevelId} onClose={() => setEditLevelId(null)} width={520}>
          <Input label="Nom du niveau" value={editLevelForm.name} onChange={v => setEditLevelForm({ ...editLevelForm, name: v })} placeholder="Technicien local" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input label="Numéro niveau" value={String(editLevelForm.level || 1)} onChange={v => setEditLevelForm({ ...editLevelForm, level: parseInt(v) || 1 })} type="number" />
            <Input label="Délai (minutes)" value={String(editLevelForm.delayMinutes || 10)} onChange={v => setEditLevelForm({ ...editLevelForm, delayMinutes: parseInt(v) || 10 })} type="number" />
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>CANAUX</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {['push', 'sms', 'email', 'phone'].map(ch => (
                <label key={ch} style={{ display: 'flex', gap: 4, alignItems: 'center', color: C.t, fontSize: 12, padding: '4px 10px', background: C.s2, borderRadius: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editLevelForm.channels?.includes(ch)} onChange={e => {
                    const current = editLevelForm.channels || []
                    setEditLevelForm({ ...editLevelForm, channels: e.target.checked ? [...current, ch] : current.filter((c: string) => c !== ch) })
                  }} />
                  {ch}
                </label>
              ))}
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>UTILISATEURS À NOTIFIER</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4, maxHeight: 200, overflowY: 'auto' }}>
              {users.map(u => (
                <label key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', color: C.t, fontSize: 12, padding: '6px 10px', background: C.s2, borderRadius: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editLevelForm.userIds?.includes(u.id)} onChange={e => {
                    const current = editLevelForm.userIds || []
                    setEditLevelForm({ ...editLevelForm, userIds: e.target.checked ? [...current, u.id] : current.filter((id: string) => id !== u.id) })
                  }} />
                  <span style={{ color: C.wh, fontWeight: 600 }}>{u.name}</span>
                  <Badge text={u.role} color={u.role === 'TECHNICIAN' ? C.gn : u.role === 'CONTROLLER' ? C.cy : u.role === 'SUPERVISOR' ? C.am : C.rd} />
                  <span style={{ color: C.td, fontSize: 11 }}>{u.zone || '—'}</span>
                </label>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
            <Btn onClick={() => setEditLevelId(null)} color={C.td} variant="outline">Annuler</Btn>
            <Btn onClick={saveLevel} color={C.gn}>💾 Enregistrer</Btn>
          </div>
        </Modal>
      )}

      {rules.length === 0 && <EmptyState icon="📢" text="Aucune règle d'escalade. Cliquez sur + Nouvelle règle." />}

      {/* Rule Modal */}
      <Modal title="Nouvelle règle d'escalade" open={ruleModal} onClose={() => setRuleModal(false)} width={520}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16, fontSize: 12, color: C.t }}>
          <strong style={{ color: C.wh }}>Étapes :</strong> 1. Choisir une zone → 2. Filtrer par marque/machine (optionnel) → 3. Ajouter les niveaux d'escalade après création
        </div>

        <Select label="Zone" value={ruleForm.zone} onChange={v => updateRuleZone(v)} required
          options={zones.map(z => ({ value: z, label: `📍 ${z} (${machines.filter(m => m.zone === z).length} machines)` }))} />

        {ruleForm.zone && (
          <div style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: C.td, fontWeight: 600, marginBottom: 6 }}>MACHINES DANS {ruleForm.zone} :</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {zoneMachines.map(m => <Badge key={m.id} text={`${m.name} (${m.brand})`} color={C.cy} />)}
            </div>
          </div>
        )}

        <Input label="Nom de la règle" value={ruleForm.name} onChange={v => setRuleForm({ ...ruleForm, name: v })} placeholder="Escalade Zone A" required />

        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Select label="Marque (optionnel)" value={ruleForm.brand} onChange={v => setRuleForm({ ...ruleForm, brand: v })}
            options={[...new Set(zoneMachines.map(m => m.brand))].map(b => ({ value: b, label: b }))} />
          <Select label="Type machine (optionnel)" value={ruleForm.machineType} onChange={v => setRuleForm({ ...ruleForm, machineType: v })}
            options={[...new Set(zoneMachines.map(m => m.type))].map(t => ({ value: t, label: t }))} />
        </div>

        <Select label="Priorité minimale (optionnel)" value={ruleForm.priority} onChange={v => setRuleForm({ ...ruleForm, priority: v })}
          options={[{ value: 'LOW', label: 'LOW' }, { value: 'MEDIUM', label: 'MEDIUM' }, { value: 'HIGH', label: 'HIGH' }, { value: 'CRITICAL', label: 'CRITICAL' }]} />

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={ruleForm.isDefault} onChange={e => setRuleForm({ ...ruleForm, isDefault: e.target.checked })} />
            <span style={{ color: C.t, fontSize: 13 }}>Règle par défaut (si aucune autre règle ne correspond)</span>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setRuleModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={createRule} color={C.gn} disabled={!ruleForm.name || (!ruleForm.zone && !ruleForm.isDefault)}>Créer la règle</Btn>
        </div>
      </Modal>

      {/* Level Modal */}
      <Modal title="Ajouter un niveau d'escalade" open={levelModal} onClose={() => setLevelModal(false)} width={520}>
        {selectedRuleZone && (
          <div style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: C.td, fontWeight: 600, marginBottom: 6 }}>PERSONNES DISPONIBLES DANS 📍 {selectedRuleZone} :</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {zoneUsers.map(u => (
                <span key={u.id} style={{ fontSize: 11, color: C.t }}>
                  {u.name} <Badge text={u.role} color={u.role === 'TECHNICIAN' ? C.gn : u.role === 'CONTROLLER' ? C.cy : C.am} />
                </span>
              ))}
              {zoneUsers.length === 0 && <span style={{ color: C.rd, fontSize: 12 }}>⚠️ Aucun utilisateur dans cette zone. Ajoutez des utilisateurs d'abord.</span>}
            </div>
          </div>
        )}

        <Input label="Nom du niveau" value={levelForm.name} onChange={v => setLevelForm({ ...levelForm, name: v })} placeholder="Technicien zone" required />

        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Numéro du niveau" value={String(levelForm.level)} onChange={v => setLevelForm({ ...levelForm, level: parseInt(v) || 1 })} type="number" />
          <Input label="Délai (minutes)" value={String(levelForm.delayMinutes)} onChange={v => setLevelForm({ ...levelForm, delayMinutes: parseInt(v) || 10 })} type="number" />
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 6, fontWeight: 500 }}>Canaux de notification</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {['push', 'sms', 'email', 'call'].map(ch => (
              <button key={ch} onClick={() => toggleChannel(ch)} style={{
                padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none',
                background: levelForm.channels.includes(ch) ? (ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd) : C.s2,
                color: levelForm.channels.includes(ch) ? '#fff' : C.td,
              }}>
                {ch === 'push' ? '📱 Push' : ch === 'sms' ? '💬 SMS' : ch === 'email' ? '📧 Email' : '📞 Appel'}
              </button>
            ))}
          </div>
        </div>

        <MultiSelect label="Personnes à notifier" selected={levelForm.userIds}
          options={zoneUsers.map(u => ({ value: u.id, label: `${u.name} (${u.role})` }))}
          onChange={ids => setLevelForm({ ...levelForm, userIds: ids })} />

        {levelForm.userIds.length === 0 && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ Sélectionnez au moins une personne à notifier.</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setLevelModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={addLevel} color={C.gn} disabled={!levelForm.name || levelForm.userIds.length === 0}>Ajouter le niveau</Btn>
        </div>
      </Modal>
    </div>
  )
}

// ============================================
// ADMIN: PLANNED STOPS
// ============================================
