import { useEffect, useMemo, useState } from 'react'
import { C } from '../constants/colors'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { Badge } from './ui/Badge'
import { Btn } from './ui/Btn'
import { Input } from './ui/Input'
import { Modal } from './ui/Modal'
import { SectionHeader } from './ui/SectionHeader'
import { can } from '../utils/permissions'
import type { CurrentUser } from '../types/domain'

/**
 * Rôles & permissions.
 *
 * Deux niveaux, délibérément :
 *   - la LISTE montre chaque rôle avec ce qu'il permet, en clair, sans clic ;
 *   - la MATRICE, dans la modale, se lit par ressource — on coche ce qu'on
 *     comprend, pas des clés `ressource:action`.
 *
 * Les rôles système sont marqués 🔒 et en lecture seule : leurs permissions
 * viennent du code et sont resynchronisées à chaque démarrage du serveur. Les
 * modifier en base serait de toute façon effacé — autant le dire plutôt que de
 * laisser essayer.
 */

interface PermissionDef {
  key: string
  resource: string
  label: string
  scope: 'platform' | 'company'
  contested: boolean
}

interface Role {
  id: string
  slug: string
  name: string
  description: string | null
  companyId: string | null
  isSystem: boolean
  scopeKind: 'PLATFORM' | 'COMPANY' | 'ASSIGNED_ONLY'
  permissions: string[]
  userCount: number
}

const SCOPE_LABEL: Record<Role['scopeKind'], string> = {
  PLATFORM: '🌍 Toutes les sociétés',
  COMPANY: '🏭 Toute sa société',
  ASSIGNED_ONLY: '🔧 Ses machines assignées',
}

const emptyForm = {
  name: '',
  description: '',
  scopeKind: 'COMPANY' as 'COMPANY' | 'ASSIGNED_ONLY',
  permissions: [] as string[],
}

export const RolesPermissionsSection = ({
  currentUser,
  selectedCompanyId,
}: {
  currentUser: CurrentUser | null
  selectedCompanyId: string
}) => {
  const [roles, setRoles] = useState<Role[]>([])
  const [catalogue, setCatalogue] = useState<{ resources: Record<string, string>; permissions: PermissionDef[] }>({
    resources: {},
    permissions: [],
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Role | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const mayManage = can(currentUser, 'role:manage')
  /** Ce que l'acteur possède lui-même : il ne peut pas accorder au-delà. */
  const mine = useMemo(() => new Set(currentUser?.permissions ?? []), [currentUser])

  const load = async () => {
    setLoading(true)
    try {
      const [r, c] = await Promise.all([
        api.get(withCompany('/roles', selectedCompanyId)),
        api.get('/roles/catalogue'),
      ])
      setRoles(r)
      setCatalogue(c)
      setError('')
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [selectedCompanyId])

  /** Permissions groupées par ressource, dans l'ordre du catalogue. */
  const grouped = useMemo(() => {
    const out: { resource: string; label: string; items: PermissionDef[] }[] = []
    for (const p of catalogue.permissions) {
      let g = out.find(x => x.resource === p.resource)
      if (!g) { g = { resource: p.resource, label: catalogue.resources[p.resource] ?? p.resource, items: [] }; out.push(g) }
      g.items.push(p)
    }
    return out
  }, [catalogue])

  const openCreate = () => {
    setForm(emptyForm)
    setEditing(null)
    setCreating(true)
  }

  const openEdit = (role: Role) => {
    setForm({
      name: role.name,
      description: role.description ?? '',
      scopeKind: role.scopeKind === 'PLATFORM' ? 'COMPANY' : role.scopeKind,
      permissions: [...role.permissions],
    })
    setEditing(role)
    setCreating(true)
  }

  const toggle = (key: string) =>
    setForm(f => ({
      ...f,
      permissions: f.permissions.includes(key)
        ? f.permissions.filter(k => k !== key)
        : [...f.permissions, key],
    }))

  const toggleGroup = (items: PermissionDef[], on: boolean) =>
    setForm(f => {
      const keys = items.filter(i => mine.has(i.key) && i.scope !== 'platform').map(i => i.key)
      const next = new Set(f.permissions)
      keys.forEach(k => (on ? next.add(k) : next.delete(k)))
      return { ...f, permissions: [...next] }
    })

  const save = async () => {
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        scopeKind: form.scopeKind,
        permissions: form.permissions,
      }
      if (editing) await api.put(`/roles/${editing.id}`, payload)
      else await api.post('/roles', { ...payload, companyId: selectedCompanyId || undefined })
      setCreating(false)
      await load()
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  const remove = async (role: Role) => {
    if (!confirm(`Supprimer le rôle « ${role.name} » ?`)) return
    try {
      await api.del(`/roles/${role.id}`)
      await load()
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  /** Résumé lisible : « 12 droits · Machines, Tickets, … ». */
  const summarise = (role: Role) => {
    const byResource = new Set(
      role.permissions
        .map(k => catalogue.permissions.find(p => p.key === k)?.resource)
        .filter(Boolean) as string[],
    )
    const names = [...byResource].map(r => (catalogue.resources[r] ?? r).replace(/^\S+\s/, ''))
    return { count: role.permissions.length, areas: names }
  }

  return (
    <div>
      <SectionHeader
        title="🔐 Rôles & permissions"
        subtitle="Les permissions sont définies par le code ; les rôles, par vous. Un rôle système est verrouillé — dupliquez-le pour l'adapter."
        action={mayManage ? <Btn onClick={openCreate}>+ Nouveau rôle</Btn> : undefined}
      />

      {error && (
        <div style={{ background: `${C.rd}18`, border: `1px solid ${C.rd}55`, borderRadius: 8, padding: 12, color: C.rd, fontSize: 13, marginBottom: 14 }}>
          ⚠️ {error}
        </div>
      )}

      {loading && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {roles.map(role => {
          const s = summarise(role)
          const contested = role.permissions.filter(
            k => catalogue.permissions.find(p => p.key === k)?.contested,
          )
          return (
            <div
              key={role.id}
              style={{
                background: C.s2, border: `1px solid ${role.isSystem ? C.b : `${C.cy}44`}`,
                borderRadius: 10, padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ color: C.wh, fontWeight: 700, fontSize: 14 }}>
                  {role.isSystem ? '🔒 ' : ''}{role.name}
                </span>
                <Badge text={SCOPE_LABEL[role.scopeKind]} color={role.scopeKind === 'PLATFORM' ? C.rd : C.cy} />
                <Badge text={`${role.userCount} personne${role.userCount > 1 ? 's' : ''}`} color={role.userCount ? C.gn : C.td} />
                {contested.length > 0 && (
                  <Badge text={`⚠️ ${contested.length} droit(s) hérité(s)`} color={C.am} />
                )}
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  {mayManage && !role.isSystem && (
                    <>
                      <Btn size="sm" variant="ghost" onClick={() => openEdit(role)}>✏️ Modifier</Btn>
                      <Btn size="sm" variant="ghost" color={C.rd} onClick={() => remove(role)}>🗑️</Btn>
                    </>
                  )}
                  {mayManage && role.isSystem && (
                    <Btn size="sm" variant="ghost" onClick={() => { openEdit(role); setEditing(null) }}>
                      ⧉ Dupliquer
                    </Btn>
                  )}
                </div>
              </div>
              {role.description && (
                <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>{role.description}</div>
              )}
              <div style={{ color: C.t, fontSize: 12, marginTop: 6 }}>
                <strong style={{ color: C.wh }}>{s.count}</strong> droit{s.count > 1 ? 's' : ''}
                {s.areas.length > 0 && <span style={{ color: C.td }}> · {s.areas.join(' · ')}</span>}
              </div>
            </div>
          )
        })}
        {!loading && roles.length === 0 && (
          <div style={{ color: C.td, fontSize: 13 }}>Aucun rôle — le serveur n'a pas encore synchronisé son catalogue.</div>
        )}
      </div>

      <Modal
        title={editing ? `Modifier « ${editing.name} »` : 'Nouveau rôle'}
        open={creating}
        onClose={() => setCreating(false)}
        width={720}
      >
        <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <Input label="Nom du rôle" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="Chef d'atelier" required />
          </div>
          <div style={{ flex: 1 }}>
            <Input label="Description" value={form.description} onChange={v => setForm({ ...form, description: v })} placeholder="Supervise la ligne de production" />
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ color: C.td, fontSize: 11, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            Portée des données
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['COMPANY', 'ASSIGNED_ONLY'] as const).map(k => (
              <button
                key={k}
                onClick={() => setForm({ ...form, scopeKind: k })}
                style={{
                  flex: 1, padding: '9px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  background: form.scopeKind === k ? `${C.cy}22` : C.s2,
                  border: `1px solid ${form.scopeKind === k ? C.cy : C.b}`,
                  color: form.scopeKind === k ? C.cy : C.t,
                }}
              >
                {SCOPE_LABEL[k]}
              </button>
            ))}
          </div>
          <div style={{ color: C.td, fontSize: 11, marginTop: 6 }}>
            Les permissions disent <em>quelles actions</em> ; la portée dit <em>sur quelles données</em>.
            Les deux se composent.
          </div>
        </div>

        <div style={{ color: C.td, fontSize: 11, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>
          Permissions — {form.permissions.length} cochée{form.permissions.length > 1 ? 's' : ''}
        </div>

        <div style={{ maxHeight: '45vh', overflowY: 'auto', paddingRight: 6 }}>
          {grouped.map(group => {
            const grantable = group.items.filter(i => mine.has(i.key) && i.scope !== 'platform')
            const allOn = grantable.length > 0 && grantable.every(i => form.permissions.includes(i.key))
            return (
              <div key={group.resource} style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{group.label}</span>
                  {grantable.length > 0 && (
                    <button
                      onClick={() => toggleGroup(group.items, !allOn)}
                      style={{ background: 'none', border: 'none', color: C.cy, fontSize: 11, cursor: 'pointer' }}
                    >
                      {allOn ? 'tout décocher' : 'tout cocher'}
                    </button>
                  )}
                </div>
                {group.items.map(item => {
                  // Deux raisons de ne pas pouvoir cocher, et elles sont
                  // différentes — on les distingue à l'écran.
                  const isPlatform = item.scope === 'platform'
                  const notMine = !mine.has(item.key)
                  const locked = isPlatform || notMine
                  const checked = form.permissions.includes(item.key)
                  return (
                    <label
                      key={item.key}
                      style={{
                        display: 'flex', alignItems: 'flex-start', gap: 8, padding: '4px 6px',
                        borderRadius: 6, cursor: locked ? 'not-allowed' : 'pointer',
                        opacity: locked ? 0.45 : 1,
                        background: checked ? `${C.cy}0e` : 'transparent',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={() => toggle(item.key)}
                        style={{ marginTop: 2, accentColor: C.cy }}
                      />
                      <span style={{ flex: 1 }}>
                        <span style={{ color: C.t, fontSize: 12.5 }}>{item.label}</span>
                        {item.contested && (
                          <span style={{ color: C.am, fontSize: 10.5, marginLeft: 6 }}>
                            ⚠️ ouverte à tous jusqu'ici
                          </span>
                        )}
                        {isPlatform && (
                          <span style={{ color: C.rd, fontSize: 10.5, marginLeft: 6 }}>
                            réservée à la plateforme
                          </span>
                        )}
                        {!isPlatform && notMine && (
                          <span style={{ color: C.td, fontSize: 10.5, marginLeft: 6 }}>
                            vous ne l'avez pas
                          </span>
                        )}
                        <div style={{ color: C.td, fontSize: 10, fontFamily: 'monospace' }}>{item.key}</div>
                      </span>
                    </label>
                  )
                })}
              </div>
            )
          })}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <Btn variant="ghost" onClick={() => setCreating(false)}>Annuler</Btn>
          <Btn onClick={save} disabled={!form.name.trim()}>
            {editing ? 'Enregistrer' : 'Créer le rôle'}
          </Btn>
        </div>
      </Modal>
    </div>
  )
}
