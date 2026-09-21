import { useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { api, apiErrorMessage } from '../services/apiClient'
import type { Company } from '../types/domain'

const EMPTY = { name: '', adminName: '', adminEmail: '', adminPassword: '' }

/**
 * Gestion des sociétés clientes — SUPER_ADMIN uniquement.
 *
 * C'est le seul endroit d'où naît un CLIENT_ADMIN : le serveur crée la société
 * et son premier admin dans une même transaction, une société sans compte pour
 * s'y connecter n'étant pas un état utile.
 */
export function AdminCompaniesPage({
  companies,
  selectedCompanyId,
  onSelectCompany,
  onRefresh,
}: {
  companies: Company[]
  selectedCompanyId: string
  onSelectCompany: (companyId: string) => void
  onRefresh: () => void
}) {
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState<{ company: Company; adminEmail: string } | null>(null)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})

  const openAdd = () => { setForm(EMPTY); setError(''); setCreated(null); setModal(true) }

  const isValid = form.name.trim() && form.adminEmail.trim() && form.adminPassword.length >= 8

  const save = async () => {
    if (!isValid || saving) return
    setSaving(true); setError('')
    try {
      const res = await api.post('/companies', {
        name: form.name.trim(),
        admin: {
          name: form.adminName.trim() || form.adminEmail.trim(),
          email: form.adminEmail.trim(),
          password: form.adminPassword,
        },
      })
      setCreated({ company: res.company, adminEmail: res.admin.email })
      onRefresh()
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title="🏢 Sociétés clientes"
        subtitle={`${companies.length} société(s) — création réservée au super-admin`}
        action={<div style={{ marginRight: 50 }}><Btn onClick={openAdd} color={C.gn}>+ Créer un client</Btn></div>}
      />

      {companies.length === 0 && <EmptyState icon="🏢" text="Aucune société. Créez votre premier client." />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {companies.map(c => (
          <Card key={c.id} style={selectedCompanyId === c.id ? { borderColor: `${C.cy}55` } : undefined}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{c.name}</span>
                  <Badge text={c.slug} color={C.cy} />
                  {!c.isActive && <Badge text="INACTIVE" color={C.rd} />}
                  {selectedCompanyId === c.id && <Badge text="SÉLECTIONNÉE" color={C.gn} />}
                </div>
                <div style={{ color: C.td, fontSize: 12, marginTop: 6 }}>
                  {c._count
                    ? `${c._count.machines} machine(s) • ${c._count.zones} zone(s) • ${c._count.users} utilisateur(s)`
                    : '—'}
                </div>
                <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, color: C.td }}>Token d'enrôlement Jetson :</span>
                  <code style={{ fontSize: 11, color: revealed[c.id] ? C.am : C.td, background: C.s2, padding: '3px 8px', borderRadius: 6, letterSpacing: 0.5 }}>
                    {revealed[c.id] ? c.enrollmentToken : '••••••••-••••-••••-••••-••••••••••••'}
                  </code>
                  <Btn onClick={() => setRevealed(r => ({ ...r, [c.id]: !r[c.id] }))} color={C.td} variant="ghost" size="sm">
                    {revealed[c.id] ? 'Masquer' : 'Afficher'}
                  </Btn>
                </div>
              </div>
              <Btn
                onClick={() => onSelectCompany(selectedCompanyId === c.id ? '' : c.id)}
                color={selectedCompanyId === c.id ? C.am : C.cy}
                variant="outline"
                size="sm"
              >
                {selectedCompanyId === c.id ? 'Quitter cette société' : 'Gérer cette société'}
              </Btn>
            </div>
          </Card>
        ))}
      </div>

      <Modal title={created ? '✅ Société créée' : '🏢 Créer un client'} open={modal} onClose={() => setModal(false)}>
        {created ? (
          <div>
            <div style={{ color: C.t, fontSize: 13, marginBottom: 14 }}>
              La société <b style={{ color: C.wh }}>{created.company.name}</b> et son administrateur{' '}
              <b style={{ color: C.wh }}>{created.adminEmail}</b> ont été créés.
            </div>
            <div style={{ background: C.s2, border: `1px solid ${C.b}`, borderRadius: 10, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: C.td, marginBottom: 6 }}>TOKEN D'ENRÔLEMENT (à configurer sur les Jetson de ce client)</div>
              <code style={{ fontSize: 12, color: C.am, wordBreak: 'break-all' }}>{created.company.enrollmentToken}</code>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={() => { onSelectCompany(created.company.id); setModal(false) }} color={C.gn}>
                Gérer cette société
              </Btn>
              <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Fermer</Btn>
            </div>
          </div>
        ) : (
          <div>
            <Input label="Nom de la société" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="Usine Nord" required />
            <div style={{ borderTop: `1px solid ${C.b}`, margin: '6px 0 14px' }} />
            <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 10 }}>Premier administrateur de cette société</div>
            <Input label="Nom de l'admin" value={form.adminName} onChange={v => setForm({ ...form, adminName: v })} placeholder="Ahmed Ben Ali" />
            <Input label="Email" value={form.adminEmail} onChange={v => setForm({ ...form, adminEmail: v })} placeholder="admin@usine-nord.local" required />
            <Input label="Mot de passe (8 caractères min.)" type="password" value={form.adminPassword} onChange={v => setForm({ ...form, adminPassword: v })} required />
            {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 12 }}>⚠️ {error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={save} color={C.gn} disabled={!isValid || saving}>{saving ? 'Création…' : 'Créer la société'}</Btn>
              <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
