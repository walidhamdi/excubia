import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { SkillChips } from '../components/ui/SkillChips'
import { DataTable, type Column } from '../components/ui/DataTable'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin, roleLabel } from '../utils/roles'
import { can } from '../utils/permissions'
import type { CurrentUser, User, Zone } from '../types/domain'

const EMPTY = {
  name: '', email: '', phone: '', password: '',
  roleId: '', zone: '', skills: [] as string[],
}

/**
 * Personnel d'usine, en table paginée. « Config » ouvre l'édition.
 *
 * Deux corrections d'ergonomie par rapport à l'ancien écran : les compétences
 * passent d'un champ « séparé par des virgules » à des chips avec
 * autocomplétion, et la zone d'un sélecteur multiple à une liste déroulante —
 * un membre du personnel appartient à une zone, pas à plusieurs.
 */
export function StaffTablePage({
  users,
  zoneList,
  currentUser,
  selectedCompanyId,
  onRefresh,
}: {
  users: User[]
  zoneList: Zone[]
  currentUser: CurrentUser | null
  selectedCompanyId: string
  onRefresh: () => void
}) {
  const superAdmin = isSuperAdmin(currentUser)
  // Gating PAR PERMISSION. `user:update` et `role:assign` sont DISTINCTS :
  // corriger un numéro de téléphone et distribuer des pouvoirs ne sont pas le
  // même geste, et les séparer permet un profil « RH » qui tient les fiches à
  // jour sans pouvoir accorder de droits.
  const canManage = can(currentUser, 'user:update')
  const canAssignRole = can(currentUser, 'role:assign')

  /**
   * Rôles attribuables : les systèmes + les personnalisés de la société.
   *
   * Chargés depuis le serveur et non figés dans le code : la liste change dès
   * qu'on crée un rôle dans Réglages, sans redéploiement. Ceux dont l'acteur
   * ne possède pas toutes les permissions sont marqués — le serveur les
   * refuserait (anti-escalade), autant le dire avant le clic.
   */
  const [roles, setRoles] = useState<{ id: string; name: string; isSystem: boolean; permissions: string[]; slug: string }[]>([])
  useEffect(() => {
    api.get(withCompany('/roles', selectedCompanyId))
      .then(setRoles)
      .catch(() => setRoles([]))
  }, [selectedCompanyId])

  const mine = new Set(currentUser?.permissions ?? [])
  const roleOptions = roles
    // Le Super Admin ne s'attribue pas via l'API : il n'existe que par le seed.
    .filter(r => r.slug !== 'super_admin')
    .map(r => ({
      value: r.id,
      label: `${r.isSystem ? '🔒 ' : ''}${r.name}${r.permissions.every(p => mine.has(p)) ? '' : ' — hors de votre portée'}`,
    }))
  const needsCompany = superAdmin && !selectedCompanyId

  const [modal, setModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [catalog, setCatalog] = useState<string[]>([])

  // Catalogue de compétences : fichier versionné côté serveur, pas une table.
  useEffect(() => {
    api.get('/skills').then(r => setCatalog(r.skills ?? [])).catch(() => setCatalog([]))
  }, [])

  const openCreate = () => {
    setForm({ ...EMPTY, zone: zoneList[0]?.name ?? '' })
    setEditId(null); setError(''); setModal(true)
  }

  const openEdit = (u: User) => {
    setForm({
      name: u.name, email: u.email, phone: u.phone || '', password: '',
      roleId: u.roleId ?? '', zone: u.zone || '', skills: u.skills ?? [],
    })
    setEditId(u.id); setError(''); setModal(true)
  }

  const save = async () => {
    setError('')
    const payload: Record<string, unknown> = {
      name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() || undefined,
      zone: form.zone, skills: form.skills,
    }
    if (form.password) payload.password = form.password
    // Ignoré par le serveur pour un CLIENT_ADMIN (403 s'il désigne une autre
    // société) : seul un super-admin a besoin de le fournir.
    if (!editId && superAdmin) payload.companyId = selectedCompanyId || undefined

    try {
      const id = editId ?? (await api.post('/users', payload)).id
      if (editId) await api.put(`/users/${editId}`, payload)

      // L'attribution passe par sa PROPRE route, qui exige `role:assign` —
      // distincte de `user:update`. Faire suivre le rôle dans le corps de
      // `PUT /users/:id` aurait rendu les deux droits indissociables.
      if (form.roleId && canAssignRole) {
        await api.post(`/roles/assign/${id}`, { roleId: form.roleId })
      }
      setModal(false); onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (u: User) => {
    askPassword('🗑️ Supprimer le membre', `${u.name} (${u.email}) sera supprimé définitivement.`,
      async () => { await api.del(`/users/${u.id}`); setModal(false); onRefresh() })
  }

  const columns: Column<User>[] = [
    {
      key: 'name', label: 'MEMBRE', sortValue: u => u.name,
      render: u => (
        <div>
          <div style={{ color: C.wh, fontWeight: 600 }}>{u.name}</div>
          <div style={{ color: C.td, fontSize: 11 }}>{u.email}</div>
        </div>
      ),
    },
    {
      key: 'role', label: 'RÔLE', sortValue: u => u.role,
      render: u => <Badge text={roleLabel[u.role] ?? u.role} color={C.cy} />,
    },
    { key: 'zone', label: 'ZONE', sortValue: u => u.zone ?? '', render: u => u.zone || '—' },
    {
      key: 'skills', label: 'COMPÉTENCES', sortValue: u => (u.skills ?? []).length,
      render: u => (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(u.skills ?? []).slice(0, 3).map(s => <Badge key={s} text={s} color={C.pu} />)}
          {(u.skills ?? []).length > 3 && (
            <span style={{ color: C.td, fontSize: 11 }}>+{(u.skills ?? []).length - 3}</span>
          )}
          {(u.skills ?? []).length === 0 && <span style={{ color: C.td, fontSize: 12 }}>—</span>}
        </div>
      ),
    },
  ]

  return (
    <div>
      <SectionHeader
        title="👥 Personnel"
        subtitle={`${users.length} membre(s)`}
        action={canManage ? (
          <div style={{ marginRight: 50 }}>
            <Btn onClick={openCreate} color={C.gn} disabled={needsCompany}>+ Ajouter un membre</Btn>
          </div>
        ) : undefined}
      />

      {needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour pouvoir créer un membre.
          </div>
        </Card>
      )}

      <DataTable
        rows={users}
        columns={columns}
        rowKey={u => u.id}
        onConfig={openEdit}
        searchValues={u => [u.name, u.email, u.role, u.zone ?? '', ...(u.skills ?? [])]}
        emptyIcon="👥"
        emptyText="Aucun membre du personnel."
      />

      <Modal title={editId ? `⚙️ ${form.name}` : '👥 Ajouter un membre'} open={modal} onClose={() => setModal(false)} width={560}>
        <Input label="Nom" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="Ahmed" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Email" value={form.email} onChange={v => setForm({ ...form, email: v })} placeholder="ahmed@usine.local" required />
          <Input label="Téléphone" value={form.phone} onChange={v => setForm({ ...form, phone: v })} placeholder="+216 XX XXX XXX" />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          {/* Personnel d'usine uniquement : la création d'un CLIENT_ADMIN se
              fait à la création de la société, et le serveur la refuse ici. */}
          <Select
            label="Rôle"
            value={form.roleId}
            onChange={v => setForm({ ...form, roleId: v })}
            options={roleOptions}
          />
          {!canAssignRole && (
            <div style={{ color: C.td, fontSize: 11, marginTop: -8, marginBottom: 10 }}>
              Vous n'avez pas le droit d'attribuer un rôle — le champ est ignoré.
            </div>
          )}
          {/* Liste déroulante et non sélection multiple : un membre appartient
              à une zone. */}
          <Select
            label="Zone"
            value={form.zone}
            onChange={v => setForm({ ...form, zone: v })}
            options={[{ value: '', label: '— Aucune —' }, ...zoneList.map(z => ({ value: z.name, label: `📍 ${z.name}` }))]}
          />
        </div>

        <SkillChips selected={form.skills} catalog={catalog} onChange={s => setForm({ ...form, skills: s })} />

        <Input
          label={editId ? 'Nouveau mot de passe (vide = inchangé)' : 'Mot de passe'}
          type="password"
          value={form.password}
          onChange={v => setForm({ ...form, password: v })}
        />

        {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
          {editId && canManage ? (
            <Btn onClick={() => remove({ ...(users.find(u => u.id === editId) as User) })} color={C.rd} variant="ghost" size="sm">🗑️ Supprimer</Btn>
          ) : <span />}
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
            <Btn onClick={save} color={C.gn} disabled={!form.name.trim() || !form.email.trim() || (!editId && !form.password)}>
              {editId ? 'Enregistrer' : 'Créer'}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  )
}
