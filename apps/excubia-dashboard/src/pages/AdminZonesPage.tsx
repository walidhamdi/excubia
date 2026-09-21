import { useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { DataTable, type Column } from '../components/ui/DataTable'
import { api, apiErrorMessage } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin } from '../utils/roles'
import type { CurrentUser, Zone } from '../types/domain'

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR') : '—'

/**
 * CRUD des zones, en table paginée — même grammaire que Machines, Tickets,
 * Personnel et Flotte : une ligne par entité, une action « Config ».
 *
 * Les cartes qu'elle remplace étaient lisibles à quatre zones et devenaient un
 * mur à quarante, sans tri ni recherche.
 *
 * Un SUPER_ADMIN doit avoir sélectionné une société pour créer : côté serveur
 * il n'appartient à aucune, et une zone sans société n'a pas de sens.
 */
export function AdminZonesPage({
  zoneList,
  currentUser,
  selectedCompanyId,
  onRefresh,
}: {
  zoneList: Zone[]
  currentUser: CurrentUser | null
  selectedCompanyId: string
  onRefresh: () => void
}) {
  const [createOpen, setCreateOpen] = useState(false)
  const [target, setTarget] = useState<Zone | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const superAdmin = isSuperAdmin(currentUser)
  // Le serveur exigera un companyId pour un SUPER_ADMIN ; inutile de le laisser
  // envoyer une requête qui reviendrait en 400.
  const needsCompany = superAdmin && !selectedCompanyId

  // La zone affichée dans le panneau vient toujours de la liste fraîche : un
  // renommage doit se refléter sans rouvrir.
  const current = target ? (zoneList.find(z => z.id === target.id) ?? null) : null

  const openCreate = () => { setName(''); setError(''); setCreateOpen(true) }
  const openConfig = (z: Zone) => { setName(z.name); setError(''); setTarget(z) }

  const create = async () => {
    if (!name.trim() || saving) return
    setSaving(true); setError('')
    try {
      await api.post('/zones', { name: name.trim(), companyId: selectedCompanyId || undefined })
      setCreateOpen(false)
      onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) } finally { setSaving(false) }
  }

  const rename = async () => {
    if (!current || !name.trim() || saving) return
    setSaving(true); setError('')
    try {
      await api.put(`/zones/${current.id}`, { name: name.trim() })
      setTarget(null)
      onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) } finally { setSaving(false) }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (zone: Zone) => {
    askPassword('🗑️ Supprimer la zone', `La zone "${zone.name}" sera supprimée définitivement.`, async () => {
      try {
        setError('')
        await api.del(`/zones/${zone.id}`)
        setTarget(null)
        onRefresh()
      } catch (e) {
        // Cas courant : le serveur refuse (409) tant que des machines y sont
        // rattachées, pour ne pas laisser Machine.zone pointer sur un libellé
        // disparu. Le message reste dans le panneau, là où le geste a eu lieu.
        setError(apiErrorMessage(e))
      }
    })
  }

  const columns: Column<Zone>[] = [
    {
      key: 'name', label: 'ZONE', sortValue: z => z.name,
      render: z => <span style={{ color: C.wh, fontWeight: 600 }}>📍 {z.name}</span>,
    },
    {
      key: 'machines', label: 'MACHINES', width: '120px',
      sortValue: z => z._count?.machines ?? 0,
      render: z => <Badge text={`${z._count?.machines ?? 0} machine(s)`} color={C.cy} />,
    },
    ...(superAdmin ? [{
      key: 'company', label: 'SOCIÉTÉ', sortValue: (z: Zone) => z.company?.name ?? '',
      render: (z: Zone) => z.company
        ? <Badge text={z.company.name} color={C.pu} />
        : <span style={{ color: C.td }}>—</span>,
    } as Column<Zone>] : []),
    {
      key: 'createdAt', label: 'CRÉÉE LE', sortValue: z => z.createdAt ?? '',
      render: z => <span style={{ color: C.td, fontSize: 12 }}>{fmt(z.createdAt)}</span>,
    },
  ]

  return (
    <div>
      <SectionHeader
        title="📍 Zones"
        subtitle={`${zoneList.length} zone(s)${needsCompany ? ' — toutes sociétés' : ''}`}
        action={
          <div style={{ marginRight: 50 }}>
            <Btn onClick={openCreate} color={C.gn} disabled={needsCompany}>+ Ajouter une zone</Btn>
          </div>
        }
      />

      {needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour pouvoir créer une zone.
          </div>
        </Card>
      )}

      <DataTable
        rows={zoneList}
        columns={columns}
        rowKey={z => z.id}
        onConfig={openConfig}
        searchValues={z => [z.name, z.company?.name ?? '']}
        emptyIcon="📍"
        emptyText="Aucune zone."
      />

      {/* ---- Config d'une zone ---- */}
      <Modal title={current ? `⚙️ ${current.name}` : ''} open={!!current} onClose={() => setTarget(null)}>
        {current && (
          <div>
            <Input label="Nom de la zone" value={name} onChange={setName} placeholder="Atelier Peinture" required />
            <div style={{ color: C.td, fontSize: 11, marginBottom: 14 }}>
              Le libellé est répercuté sur les machines de cette zone : l'escalade et les analytics
              s'appuient encore dessus.
            </div>

            <div style={{ background: C.s2, borderRadius: 8, padding: '10px 12px', marginBottom: 14 }}>
              <span style={{ color: C.td, fontSize: 12 }}>Machines rattachées : </span>
              <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{current._count?.machines ?? 0}</span>
              {(current._count?.machines ?? 0) > 0 && (
                <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>
                  La suppression sera refusée tant qu'une machine y est rattachée.
                </div>
              )}
            </div>

            {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 12 }}>⚠️ {error}</div>}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <Btn onClick={() => remove(current)} color={C.rd} variant="ghost" size="sm">🗑️ Supprimer</Btn>
              <div style={{ display: 'flex', gap: 8 }}>
                <Btn onClick={() => setTarget(null)} color={C.td} variant="outline">Fermer</Btn>
                <Btn onClick={rename} color={C.gn} disabled={!name.trim() || name.trim() === current.name || saving}>
                  {saving ? 'Enregistrement…' : 'Renommer'}
                </Btn>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- Création ---- */}
      <Modal title="📍 Ajouter une zone" open={createOpen} onClose={() => setCreateOpen(false)}>
        <Input label="Nom de la zone" value={name} onChange={setName} placeholder="Atelier Peinture" required />
        {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 12 }}>⚠️ {error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn onClick={() => setCreateOpen(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={create} color={C.gn} disabled={!name.trim() || saving}>{saving ? 'Enregistrement…' : 'Créer'}</Btn>
        </div>
      </Modal>
    </div>
  )
}
