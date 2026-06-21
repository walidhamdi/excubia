import { useState, useEffect } from 'react'
import { API } from '../config'
import { C, priorityColor } from '../constants/colors'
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
import { KnowledgeDetailView } from '../components/KnowledgeDetailView'
import type { KnowledgeEntry } from '../types/domain'

export function AdminKnowledgePage() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([])
  const [filterBrand, setFilterBrand] = useState('')
  const [filterCode, setFilterCode] = useState('')
  const [modal, setModal] = useState(false)
  const [selectedKb, setSelectedKb] = useState<KnowledgeEntry | null>(null)
  const [detailData, setDetailData] = useState<any>(null)
  const [form, setForm] = useState({ errorCode: '', machineType: '', brand: '', title: '', symptoms: '', causes: '', solutions: '', avgRepairTime: '', partsNeeded: '' })
  const [pwdConfirm, setPwdConfirm] = useState<{ open: boolean; action: null | (() => Promise<void>); title: string; message: string }>({ open: false, action: null, title: '', message: '' })

  const verifyPassword = async (password: string): Promise<boolean> => {
    try {
      const token = localStorage.getItem('excubia_token')
      const r = await fetch(`${API}/auth/verify-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ password }),
      })
      const d = await r.json()
      return d.valid === true
    } catch { return false }
  }

  const askPassword = (title: string, message: string, action: () => Promise<void>) => {
    setPwdConfirm({ open: true, title, message, action })
  }

  const onPasswordOk = async (password: string): Promise<boolean> => {
    const valid = await verifyPassword(password)
    if (valid && pwdConfirm.action) {
      await pwdConfirm.action()
    }
    return valid
  }
  useEffect(() => { loadKnowledge() }, [])

  const loadKnowledge = async () => {
    try {
      const d = await api.get('/knowledge')
      setEntries(d)
    } catch {}
  }

  const openDetail = async (e: KnowledgeEntry) => {
    try {
      // Recharger la fiche fraîche avant d'ouvrir
      const freshKb = await api.get(`/knowledge/${e.id}`)
      setSelectedKb(freshKb)
      const d = await api.get(`/knowledge/${e.id}/interventions`)
      setDetailData(d)
    } catch {
      setSelectedKb(e)
      setDetailData(null)
    }
  }

  const closeDetail = () => { setSelectedKb(null); setDetailData(null) }

  const save = async () => {
    if (!form.errorCode || !form.title) return
    await api.post('/knowledge', {
      ...form,
      symptoms: form.symptoms.split(',').map(s => s.trim()).filter(Boolean),
      causes: form.causes.split(',').map(s => s.trim()).filter(Boolean),
      solutions: form.solutions.split(',').map(s => s.trim()).filter(Boolean),
      partsNeeded: form.partsNeeded.split(',').map(s => s.trim()).filter(Boolean),
      avgRepairTime: parseInt(form.avgRepairTime) || null,
    })
    setModal(false); loadKnowledge()
  }

  const addSolution = async (kbId: string, solution: string) => {
    if (!solution.trim()) return
    await api.post(`/knowledge/${kbId}/solutions`, { solution: solution.trim() })
    await openDetail(entries.find(e => e.id === kbId)!)
    loadKnowledge()
  }

  const removeSolution = (kbId: string, index: number) => {
    askPassword(
      '🗑️ Supprimer solution',
      'Cette solution sera retirée de la fiche. L\'historique des interventions reste intact.',
      async () => {
        const token = localStorage.getItem('excubia_token')
        const r = await fetch(`${API}/knowledge/${kbId}/solutions/${index}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        })
        if (r.ok) {
          await openDetail(entries.find(e => e.id === kbId)!)
          loadKnowledge()
        }
      }
    )
  }

  const deleteFiche = (kbId: string) => {
    askPassword(
      '🗑️ Supprimer la fiche',
      'La fiche sera définitivement supprimée. Les tickets associés (historique) restent intacts dans la base.',
      async () => {
        await api.del(`/knowledge/${kbId}`)
        closeDetail()
        loadKnowledge()
      }
    )
  }

  // Filtrage
  const brands = Array.from(new Set(entries.map(e => e.brand).filter(Boolean)))
  const filtered = entries.filter(e => {
    if (filterBrand && e.brand !== filterBrand) return false
    if (filterCode && !e.errorCode.includes(filterCode)) return false
    return true
  })

  return (
    <div>
      <SectionHeader
        title="📚 Base de connaissances"
        subtitle={`${filtered.length} fiche${filtered.length > 1 ? 's' : ''} • Filtrable par machine et code erreur`}
        action={
          <div style={{ marginRight: 50 }}>
            <Btn onClick={() => { setForm({ errorCode: '', machineType: '', brand: '', title: '', symptoms: '', causes: '', solutions: '', avgRepairTime: '', partsNeeded: '' }); setModal(true) }} color={C.gn}>
              + Nouvelle fiche
            </Btn>
          </div>
        }
      />

      {/* Filtres */}
      <Card>
        <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🏭 MARQUE / MACHINE</label>
            <select
              value={filterBrand}
              onChange={e => setFilterBrand(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, marginTop: 4 }}
            >
              <option value="">Toutes les marques</option>
              {brands.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🚨 CODE ERREUR</label>
            <input
              value={filterCode}
              onChange={e => setFilterCode(e.target.value)}
              placeholder="4523"
              style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, marginTop: 4 }}
            />
          </div>
          <Btn onClick={() => { setFilterBrand(''); setFilterCode('') }} color={C.td} variant="outline">🔄 Reset</Btn>
        </div>
      </Card>

      {/* Liste des fiches */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 12, marginTop: 16 }}>
        {filtered.map(e => (
          <Card key={e.id}>
            <div style={{ cursor: 'pointer' }} onClick={() => openDetail(e)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div>
                  <span style={{ color: C.rd, fontWeight: 700, fontSize: 16 }}>#{e.errorCode}</span>
                  {e.validatedBy && <Badge text="✓ VALIDÉE" color={C.gn} />}
                  <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, marginTop: 2 }}>{e.title}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: C.am, fontSize: 20, fontWeight: 700 }}>{e.occurrences}×</div>
                  <div style={{ color: C.td, fontSize: 10 }}>occurrences</div>
                </div>
              </div>
              {e.brand && <div style={{ color: C.td, fontSize: 12 }}>🏭 {e.brand} {e.machineType || ''}</div>}
              {e.causes?.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>⚠️ CAUSES ({e.causes.length})</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{e.causes.slice(0, 3).map((c, i) => <Badge key={i} text={c} color={C.am} />)}</div>
                </div>
              )}
              {e.solutions?.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>✅ SOLUTIONS ({e.solutions.length})</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{e.solutions.slice(0, 3).map((s, i) => <Badge key={i} text={s} color={C.gn} />)}</div>
                </div>
              )}
              {e.avgRepairTime && <div style={{ marginTop: 6, color: C.cy, fontSize: 12 }}>⏱️ Temps moyen: {e.avgRepairTime} min</div>}
              <div style={{ marginTop: 10, padding: '6px 10px', background: C.s2, borderRadius: 6, textAlign: 'center', color: C.cy, fontSize: 11, fontWeight: 600 }}>
                👁️ Cliquer pour voir les détails
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="📚" text="Aucune fiche trouvée avec ces filtres." />}
      </div>

      {/* Modal Nouvelle fiche */}
      <Modal title="Nouvelle fiche" open={modal} onClose={() => setModal(false)} width={560}>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Code erreur" value={form.errorCode} onChange={v => setForm({ ...form, errorCode: v })} placeholder="4523" required />
          <Input label="Titre" value={form.title} onChange={v => setForm({ ...form, title: v })} placeholder="Crimp force out of range" required />
          <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" />
          <Input label="Modèle machine" value={form.machineType} onChange={v => setForm({ ...form, machineType: v })} placeholder="Kappa 320" />
        </div>
        <Input label="Symptômes (virgule)" value={form.symptoms} onChange={v => setForm({ ...form, symptoms: v })} placeholder="Force basse, pièce mal sertie" />
        <Input label="Causes (virgule)" value={form.causes} onChange={v => setForm({ ...form, causes: v })} placeholder="Applicateur décalé, mâchoires usées" />
        <Input label="Solutions (virgule)" value={form.solutions} onChange={v => setForm({ ...form, solutions: v })} placeholder="Réalignement, remplacement mâchoires" />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Temps moyen (min)" value={form.avgRepairTime} onChange={v => setForm({ ...form, avgRepairTime: v })} type="number" />
          <Input label="Pièces (virgule)" value={form.partsNeeded} onChange={v => setForm({ ...form, partsNeeded: v })} placeholder="KOM-2345" />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.errorCode || !form.title}>Créer</Btn>
        </div>
      </Modal>
      
      {/* Modal confirmation password */}
      <PasswordConfirmModal
        open={pwdConfirm.open}
        title={pwdConfirm.title}
        message={pwdConfirm.message}
        onClose={() => setPwdConfirm({ open: false, action: null, title: '', message: '' })}
        onConfirm={onPasswordOk}
      />

      {/* Modal Détail fiche */}
      {selectedKb && (
        <Modal title={`📋 #${selectedKb.errorCode} — ${selectedKb.title}`} open={!!selectedKb} onClose={closeDetail} width={900}>
          <KnowledgeDetailView
            kb={selectedKb}
            detail={detailData}
            onAddSolution={(s) => addSolution(selectedKb.id, s)}
            onRemoveSolution={(i) => removeSolution(selectedKb.id, i)}
            onDelete={() => deleteFiche(selectedKb.id)}
            onRefresh={() => openDetail(selectedKb)}
          />
        </Modal>
      )}
    </div>
  )
}

// ============================================
// KNOWLEDGE DETAIL VIEW
// ============================================
