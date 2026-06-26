import { useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { EmptyState } from '../components/ui/EmptyState'
import { api } from '../services/apiClient'
import type { Machine, PlannedStop } from '../types/domain'

export function AdminStopsPage({ plannedStops, machines, onRefresh }: { plannedStops: PlannedStop[]; machines: Machine[]; onRefresh: () => void }) {
  const { askPassword } = useConfirmPassword()
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({ machineId: '', type: 'PREVENTIVE', description: '', startAt: '', endAt: '', createdBy: 'admin' })
  const stopTypeLabels: Record<string, string> = {
    SHIFT_CHANGE: '🔄 Changement d\'équipe', BREAK: '☕ Pause', PREVENTIVE: '🔧 Maintenance préventive',
    PRODUCTION_CHANGE: '🏭 Changement production', CALIBRATION: '📐 Calibration', WEEKEND: '📅 Weekend', CUSTOM: '📝 Autre'
  }
  const save = async () => {
    if (!form.machineId || !form.startAt || !form.endAt) return
    await api.post('/escalation/planned-stops', form); setModal(false); onRefresh()
  }
  const handleDelete = (ps: PlannedStop) => {
    askPassword(
      '🗑️ Supprimer arrêt planifié',
      `L'arrêt "${stopTypeLabels[ps.type] || ps.type}" de la machine ${ps.machine?.name} sera supprimé.`,
      async () => {
        await api.del(`/escalation/planned-stops/${ps.id}`)
        onRefresh()
      }
    )
  }
  return (
    <div>
      <SectionHeader title="📅 Arrêts planifiés" subtitle="Les arrêts planifiés ne génèrent pas de fausses alertes"
       action={<div style={{ marginRight: 50 }}><Btn onClick={() => { setForm({ machineId: machines[0]?.id || '', type: 'PREVENTIVE', description: '', startAt: '', endAt: '', createdBy: 'admin' }); setModal(true) }} color={C.gn}>+ Planifier un arrêt</Btn></div>} />
      {plannedStops.map(ps => (
        <Card key={ps.id} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{ps.machine?.name}</div>
              <div style={{ color: C.td, fontSize: 12 }}>{stopTypeLabels[ps.type] || ps.type} {ps.description && `— ${ps.description}`}</div>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>{new Date(ps.startAt).toLocaleString()} → {new Date(ps.endAt).toLocaleString()}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Badge text={new Date(ps.endAt) > new Date() ? 'Planifié' : 'Passé'} color={new Date(ps.endAt) > new Date() ? C.cy : C.td} />
              <button onClick={() => handleDelete(ps)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer">🗑️</button>
            </div>
          </div>
        </Card>
      ))}
      {plannedStops.length === 0 && <EmptyState icon="📅" text="Aucun arrêt planifié" />}
      <Modal title="Planifier un arrêt" open={modal} onClose={() => setModal(false)}>
        <Select label="Machine" value={form.machineId} onChange={v => setForm({ ...form, machineId: v })} required
          options={machines.map(m => ({ value: m.id, label: `${m.name} (${m.zone})` }))} />
        <Select label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })}
          options={Object.entries(stopTypeLabels).map(([v, l]) => ({ value: v, label: l }))} />
        <Input label="Description" value={form.description} onChange={v => setForm({ ...form, description: v })} placeholder="Calibration annuelle" />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Début" value={form.startAt} onChange={v => setForm({ ...form, startAt: v })} type="datetime-local" required />
          <Input label="Fin" value={form.endAt} onChange={v => setForm({ ...form, endAt: v })} type="datetime-local" required />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.machineId || !form.startAt || !form.endAt}>Planifier</Btn>
        </div>
      </Modal>
    </div>
  )
}
// ============================================
// GLOBAL PASSWORD CONFIRM CONTEXT
// ============================================
