import { useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { MultiSelect } from '../components/ui/MultiSelect'
import { SectionHeader } from '../components/ui/SectionHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { api, apiErrorMessage } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin, STAFF_ROLES } from '../utils/roles'
import type { CurrentUser, User } from '../types/domain'

export function AdminUsersPage({
  users,
  zones,
  currentUser,
  selectedCompanyId,
  onRefresh,
}: {
  users: User[]
  zones: string[]
  currentUser: CurrentUser | null
  selectedCompanyId: string
  onRefresh: () => void
}) {
  const [modal, setModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: 'temp123', role: 'TECHNICIAN', zone: '', skills: '' })
  const [error, setError] = useState('')

  const superAdmin = isSuperAdmin(currentUser)
  // Un SUPER_ADMIN n'a pas de société : le serveur exige qu'il en désigne une
  // (400 sinon), d'où le blocage tant que le sélecteur est sur « Toutes ».
  const needsCompany = superAdmin && !selectedCompanyId

  const openAdd = () => {
    setForm({ name: '', email: '', phone: '', password: 'temp123', role: 'TECHNICIAN', zone: zones[0] || '', skills: '' })
    setEditId(null); setError(''); setModal(true)
  }

  const openEdit = (u: User) => {
    setForm({ name: u.name, email: u.email, phone: u.phone || '', password: '', role: u.role, zone: u.zone || '', skills: u.skills?.join(', ') || '' })
    setEditId(u.id); setError(''); setModal(true)
  }

  const save = async () => {
    if (!form.name || !form.email || !form.zone) return
    setError('')
    const data: any = { ...form, skills: form.skills.split(',').map(s => s.trim()).filter(Boolean) }
    if (!data.password) delete data.password
    // Le serveur ignore ce champ pour un CLIENT_ADMIN (et renvoie 403 s'il
    // désigne une autre société) : seul un SUPER_ADMIN a besoin de le fournir.
    if (!editId && superAdmin) data.companyId = selectedCompanyId || undefined
    try {
      if (editId) { await api.put(`/users/${editId}`, data) }
      else { await api.post('/users', data) }
      setModal(false); onRefresh()
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (user: User) => {
    askPassword(
      '🗑️ Supprimer utilisateur',
      `L'utilisateur "${user.name}" (${user.email}) sera supprimé définitivement.`,
      async () => {
        await api.del(`/users/${user.id}`)
        onRefresh()
      }
    )
  }

  // Grouper par zone
  const usersByZone = zones.reduce((acc: Record<string, User[]>, z) => {
    acc[z] = users.filter(u => u.zone?.includes(z)); return acc
  }, {})
  const noZoneUsers = users.filter(u => !u.zone)

  return (
    <div>
      <SectionHeader title="👥 Personnel" subtitle={`${users.length} utilisateurs • ${zones.length} zones`}
        action={<div style={{ marginRight: 50}}><Btn onClick={openAdd} color={C.gn} disabled={needsCompany}>+ Ajouter un membre</Btn></div>} />

      {needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour pouvoir créer un membre du personnel.
          </div>
        </Card>
      )}

      {zones.map(zone => {
        const zoneUsers = usersByZone[zone] || []
        if (zoneUsers.length === 0) return null
        return (
          <div key={zone} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({zoneUsers.length} personnes)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {zoneUsers.map(u => (
                <Card key={u.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                      <div style={{ width: 36, height: 36, borderRadius: '50%', background: C.s2, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, color: C.cy, fontWeight: 700 }}>
                        {u.name.charAt(0)}
                      </div>
                      <div>
                        <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{u.name}</div>
                         <div style={{ color: C.td, fontSize: 12 }}>{u.email} {u.phone && `• ${u.phone}`}</div>
                        <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>{u.zone?.split(',').filter(Boolean).map(z => <Badge key={z} text={`📍 ${z}`} color={C.cy} />)}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {u.skills?.map(s => <Badge key={s} text={s} color={C.pu} />)}
                      <Badge text={u.role} color={u.role === 'CLIENT_ADMIN' || u.role === 'SUPER_ADMIN' ? C.rd : u.role === 'SUPERVISOR' ? C.am : u.role === 'CONTROLLER' ? C.cy : C.gn} />
                       <Btn onClick={() => openEdit(u)} color={C.cy} variant="outline" size="sm">Modifier</Btn>
                      <Btn onClick={() => remove(u)} color={C.rd} variant="ghost" size="sm">✕</Btn>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )
      })}

      {noZoneUsers.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>⚠️ Sans zone assignée</div>
          {noZoneUsers.map(u => (
            <Card key={u.id} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ color: C.wh }}>{u.name} — {u.email}</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Badge text={u.role} color={C.am} />
                  <Btn onClick={() => openEdit(u)} color={C.cy} variant="ghost" size="sm">✏️</Btn>
                  <Btn onClick={() => remove(u)} color={C.rd} variant="ghost" size="sm">✕</Btn>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {users.length === 0 && <EmptyState icon="👥" text="Aucun utilisateur." />}

      <Modal title={editId ? `Modifier ${form.name}` : 'Ajouter un utilisateur'} open={modal} onClose={() => setModal(false)}>
        <Input label="Nom" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="Ahmed" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Email" value={form.email} onChange={v => setForm({ ...form, email: v })} placeholder="ahmed@usine.com" required />
          <Input label="Téléphone" value={form.phone} onChange={v => setForm({ ...form, phone: v })} placeholder="+216 XX XXX XXX" />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          {/* Personnel d'usine uniquement. La création d'un CLIENT_ADMIN se
              fait à la création de la société (page Sociétés, super-admin) ;
              le serveur la refuse en 403 depuis ici. */}
          <Select label="Rôle" value={form.role} onChange={v => setForm({ ...form, role: v })} options={STAFF_ROLES} />
          <MultiSelect label="Zone(s) assignée(s) *" selected={form.zone.split(',').filter(Boolean)}
            options={zones.map(z => ({ value: z, label: `📍 ${z}` }))}
            onChange={v => setForm({ ...form, zone: v.join(',') })} />
        </div>
        <Input label="Compétences (séparées par virgule)" value={form.skills} onChange={v => setForm({ ...form, skills: v })} placeholder="electrique, mecanique, sertissage" />
         <Input label={editId ? "Nouveau mot de passe (laisser vide pour ne pas changer)" : "Mot de passe"} value={form.password} onChange={v => setForm({ ...form, password: v })} type="password" />

          {!form.zone && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ Sélectionnez au moins une zone.</div>}
          {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.name || !form.email || !form.zone}>{editId ? 'Enregistrer' : 'Ajouter'}</Btn>
        </div>
      </Modal>
    </div>
  )
}

// ============================================
// ADMIN: ESCALATION (par zone + machine)
// ============================================
