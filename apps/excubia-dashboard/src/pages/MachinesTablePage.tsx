import { useState } from 'react'
import { C, statusColor, statusLabel } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { DataTable, type Column } from '../components/ui/DataTable'
import { MachineConfigPanel } from '../components/MachineConfigPanel'
import { api, apiErrorMessage } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin } from '../utils/roles'
import type { CurrentUser, Machine, Ticket, User, Zone } from '../types/domain'
import { displayState } from '../types/domain'

/**
 * Présence du boîtier — LUE, jamais recalculée.
 *
 * Ce fichier avait sa propre constante (2 minutes) et son propre calcul :
 * c'était la quatrième définition de « hors ligne » du projet, et celle qui
 * s'affichait. Le serveur la calcule désormais une fois, avec le seuil adapté
 * à la cadence de CE boîtier, et l'envoie dans `jetson.online` — aussi bien
 * dans `GET /machines` que dans le push `machine:update`.
 */
const jetsonOnline = (j: Machine['jetson']): boolean => j?.online === true

const timeAgo = (iso: string | null | undefined): string => {
  if (!iso) return 'jamais vu'
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `il y a ${s}s`
  if (s < 3600) return `il y a ${Math.floor(s / 60)}min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)}h`
  return `il y a ${Math.floor(s / 86400)}j`
}

/**
 * Machines, en table paginée. « Config » ouvre le panneau à onglets.
 *
 * Remplace la liste groupée par zone : le regroupement était lisible à quatre
 * machines, illisible à quarante. La zone reste une colonne, donc triable et
 * cherchable.
 */
export function MachinesTablePage({
  machines,
  zoneList,
  staff,
  tickets,
  currentUser,
  selectedCompanyId,
  onRefresh,
}: {
  machines: Machine[]
  zoneList: Zone[]
  staff: User[]
  tickets: Ticket[]
  currentUser: CurrentUser | null
  selectedCompanyId: string
  onRefresh: () => void
}) {
  const superAdmin = isSuperAdmin(currentUser)
  const canManage = superAdmin || currentUser?.role === 'CLIENT_ADMIN'
  // Le serveur refuse (400) une création par un super-admin qui n'a désigné
  // aucune société : il n'en possède aucune.
  const needsCompany = superAdmin && !selectedCompanyId

  const [config, setConfig] = useState<Machine | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({ name: '', type: '', brand: '', line: '', zoneId: '' })
  const [error, setError] = useState('')

  // La machine affichée dans le panneau vient toujours de la liste fraîche :
  // une affectation faite dans un onglet doit se refléter immédiatement.
  const current = config ? (machines.find(m => m.id === config.id) ?? null) : null

  const create = async () => {
    setError('')
    try {
      await api.post('/machines', {
        name: form.name.trim(), type: form.type, brand: form.brand, line: form.line,
        zoneId: form.zoneId || null,
        companyId: selectedCompanyId || undefined,
      })
      setCreateOpen(false)
      setForm({ name: '', type: '', brand: '', line: '', zoneId: '' })
      onRefresh()
    } catch (e) { setError(apiErrorMessage(e)) }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (m: Machine) => {
    askPassword(
      '🗑️ Supprimer la machine',
      `"${m.name}" sera supprimée définitivement, avec ses événements et ses ordres de réparation.`,
      async () => { await api.del(`/machines/${m.id}`); setConfig(null); onRefresh() },
    )
  }

  const columns: Column<Machine>[] = [
    {
      key: 'name', label: 'MACHINE', sortValue: m => m.name,
      render: m => (
        <div>
          <div style={{ color: C.wh, fontWeight: 600 }}>{m.name}</div>
          <div style={{ color: C.td, fontSize: 11 }}>{m.brand || '—'} · {m.type || '—'}</div>
        </div>
      ),
    },
    {
      key: 'zone', label: 'ZONE', sortValue: m => m.assignedZone?.name ?? '',
      render: m => m.assignedZone
        ? <span style={{ color: C.t }}>📍 {m.assignedZone.name}</span>
        : <span style={{ color: C.am, fontSize: 12 }}>non assignée</span>,
    },
    {
      key: 'status', label: 'ÉTAT', sortValue: m => m.status,
      render: m => <Badge text={statusLabel[displayState(m)] ?? displayState(m)} color={statusColor[displayState(m)] ?? C.td} />,
    },
    {
      // Trié sur la présence, pas sur « a un boîtier » : une machine équipée
      // d'un boîtier muet est le cas qu'on veut voir remonter en premier.
      key: 'jetson', label: 'BOÎTIER', sortValue: m => (!m.jetson ? 0 : jetsonOnline(m.jetson) ? 2 : 1),
      render: m => {
        if (!m.jetson) return <Badge text="aucun" color={C.am} />
        const online = jetsonOnline(m.jetson)
        return (
          <div>
            <Badge text={online ? '🟢 en ligne' : '⚫ hors ligne'} color={online ? C.gn : C.rd} />
            <div style={{ color: C.td, fontSize: 10, marginTop: 3 }}>
              {timeAgo(m.jetson.lastHeartbeatAt ?? m.jetson.lastSeenAt)}
              {m.jetson.lastKnownIp && ` · ${m.jetson.lastKnownIp}`}
            </div>
          </div>
        )
      },
    },
    {
      key: 'techs', label: 'TECHS', width: '80px',
      sortValue: m => m.technicians?.length ?? 0,
      render: m => <span style={{ color: C.t }}>{m.technicians?.length ?? 0}</span>,
    },
  ]

  return (
    <div>
      <SectionHeader
        title="⚙️ Machines"
        subtitle={`${machines.length} machine(s)`}
        action={canManage ? (
          <div style={{ marginRight: 50 }}>
            <Btn onClick={() => { setError(''); setCreateOpen(true) }} color={C.gn} disabled={needsCompany}>
              + Créer une machine
            </Btn>
          </div>
        ) : undefined}
      />

      {needsCompany && (
        <Card style={{ marginBottom: 14, borderColor: `${C.am}40` }}>
          <div style={{ color: C.am, fontSize: 13 }}>
            ⚠️ Sélectionnez une société dans l'en-tête pour pouvoir créer une machine.
          </div>
        </Card>
      )}

      <DataTable
        rows={machines}
        columns={columns}
        rowKey={m => m.id}
        onConfig={setConfig}
        searchValues={m => [m.name, m.brand, m.type, m.assignedZone?.name ?? '', m.status]}
        emptyIcon="🏭"
        emptyText="Aucune machine."
      />

      <Modal
        title={current ? `⚙️ ${current.name}` : ''}
        open={!!current}
        onClose={() => setConfig(null)}
        width={640}
      >
        {current && (
          <div>
            <MachineConfigPanel
              machine={current}
              zoneList={zoneList}
              staff={staff}
              tickets={tickets.filter(t => t.machine?.id === current.id)}
              canManage={canManage}
              onRefresh={onRefresh}
            />
            {canManage && (
              <div style={{ marginTop: 14 }}>
                <Btn onClick={() => remove(current)} color={C.rd} variant="ghost" size="sm">
                  🗑️ Supprimer la machine
                </Btn>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal title="🏭 Créer une machine" open={createOpen} onClose={() => setCreateOpen(false)}>
        <Input label="Nom de la machine" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="KOMAX Kappa 320 - L3" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })} placeholder="Cut & Strip" />
          <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Select
            label="Zone (optionnel)"
            value={form.zoneId}
            onChange={v => setForm({ ...form, zoneId: v })}
            options={[{ value: '', label: '— Non assignée —' }, ...zoneList.map(z => ({ value: z.id, label: `📍 ${z.name}` }))]}
          />
          <Input label="Ligne (optionnel)" value={form.line} onChange={v => setForm({ ...form, line: v })} placeholder="Ligne 3" />
        </div>
        <div style={{ fontSize: 11, color: C.td, marginBottom: 12 }}>
          Le boîtier s'affecte ensuite, depuis l'onglet « Boîtier » ou la page Flotte.
        </div>
        {error && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ {error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn onClick={() => setCreateOpen(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={create} color={C.gn} disabled={!form.name.trim()}>Créer</Btn>
        </div>
      </Modal>
    </div>
  )
}
