import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import { isSuperAdmin } from '../utils/roles'
import type { Company, CurrentUser, Jetson, Machine } from '../types/domain'

const STATUS_LABEL: Record<Jetson['status'], string> = {
  UNALLOCATED: 'Non alloué',
  AVAILABLE: 'Disponible',
  BOUND: 'En service',
}

const STATUS_COLOR: Record<Jetson['status'], string> = {
  UNALLOCATED: C.td,
  AVAILABLE: C.cy,
  BOUND: C.gn,
}

const timeAgo = (iso: string | null): string => {
  if (!iso) return 'jamais'
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return `il y a ${seconds}s`
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)}min`
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)}h`
  return `il y a ${Math.floor(seconds / 86400)}j`
}

/**
 * Flotte de boîtiers edge.
 *
 * Un boîtier est physique et déplaçable ; la machine est l'équipement. Cette
 * page rend visible la distinction, avec deux mouvements bien séparés :
 *
 *   — ALLOCATION (super-admin) : de quelle usine le boîtier est la propriété.
 *     C'est le déplacement usine → usine.
 *   — AFFECTATION (admin d'usine) : quelle machine il surveille. C'est le
 *     déplacement machine → machine, qui ne remonte jamais à la plateforme.
 *
 * Aucune de ces opérations ne demande de reflasher quoi que ce soit : le
 * matricule est gravé une fois, le reste est une écriture en base.
 */
export function AdminJetsonsPage({
  currentUser,
  companies,
  selectedCompanyId,
}: {
  currentUser: CurrentUser | null
  companies: Company[]
  selectedCompanyId: string
}) {
  const superAdmin = isSuperAdmin(currentUser)

  const [jetsons, setJetsons] = useState<Jetson[]>([])
  const [machines, setMachines] = useState<Machine[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [created, setCreated] = useState<Jetson | null>(null)

  const [target, setTarget] = useState<Jetson | null>(null)

  const load = async () => {
    setError('')
    try {
      const [j, m] = await Promise.all([
        api.get(withCompany('/jetsons', selectedCompanyId)),
        api.get(withCompany('/machines', selectedCompanyId)).catch(() => []),
      ])
      setJetsons(j)
      setMachines(m)
    } catch (e) {
      setError(apiErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [selectedCompanyId])

  const act = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
      await load()
      // Le boîtier ouvert dans la modale doit refléter son nouvel état.
      if (target) {
        const fresh = await api.get(`/jetsons/${target.id}`).catch(() => null)
        setTarget(fresh)
      }
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  const create = async () => {
    setError('')
    try {
      const jetson = await api.post('/jetsons', {
        label: label.trim() || undefined,
        companyId: selectedCompanyId || undefined,
      })
      setCreated(jetson)
      await load()
    } catch (e) {
      setError(apiErrorMessage(e))
    }
  }

  const { askPassword } = useConfirmPassword()
  const remove = (jetson: Jetson) => {
    askPassword(
      '🗑️ Retirer le boîtier',
      `Le boîtier ${jetson.label ?? jetson.matricule} sera retiré de la flotte.`,
      () => act(() => api.del(`/jetsons/${jetson.id}`)),
    )
  }

  /** Machines de la société du boîtier, encore sans boîtier. */
  const bindableMachines = (jetson: Jetson) =>
    machines.filter(
      m => m.companyId === jetson.companyId && (!m.jetson || m.jetson.id === jetson.id),
    )

  const bound = jetsons.filter(j => j.status === 'BOUND')
  const available = jetsons.filter(j => j.status === 'AVAILABLE')
  const unallocated = jetsons.filter(j => j.status === 'UNALLOCATED')

  const renderJetson = (j: Jetson) => (
    <Card key={j.id} style={{ marginBottom: 8, borderLeft: `3px solid ${STATUS_COLOR[j.status]}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>
              {j.label ?? 'Boîtier sans nom'}
            </span>
            <Badge text={STATUS_LABEL[j.status]} color={STATUS_COLOR[j.status]} />
            <Badge text={j.online ? '🟢 En ligne' : '⚫ Hors ligne'} color={j.online ? C.gn : C.td} />
            {superAdmin && j.company && <Badge text={j.company.name} color={C.pu} />}
          </div>

          <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>
            {j.machine ? <>Surveille <b style={{ color: C.t }}>{j.machine.name}</b></> : 'Aucune machine surveillée'}
            {j.lastKnownIp && <> • {j.lastKnownIp}</>}
            {' • '}vu {timeAgo(j.lastHeartbeatAt ?? j.lastSeenAt)}
          </div>

          <div style={{ fontSize: 10, color: C.td, marginTop: 4, letterSpacing: 0.4 }}>
            matricule <code style={{ color: C.t }}>{j.matricule}</code> — flashé sur le boîtier
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn onClick={() => setTarget(j)} color={C.cy} variant="outline" size="sm">
            ⚙️ Gérer
          </Btn>
          {superAdmin && (
            <Btn onClick={() => remove(j)} color={C.rd} variant="ghost" size="sm">🗑️</Btn>
          )}
        </div>
      </div>
    </Card>
  )

  const section = (title: string, hint: string, list: Jetson[]) =>
    list.length === 0 ? null : (
      <div style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
          <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>{title}</span>
          <span style={{ color: C.td, fontSize: 12 }}>({list.length}) — {hint}</span>
        </div>
        {list.map(renderJetson)}
      </div>
    )

  return (
    <div>
      <SectionHeader
        title="📡 Flotte Jetson"
        subtitle={`${jetsons.length} boîtier(s) • ${bound.length} en service • ${available.length} disponible(s)`}
        action={
          superAdmin ? (
            <div style={{ marginRight: 50 }}>
              <Btn onClick={() => { setLabel(''); setCreated(null); setError(''); setCreateOpen(true) }} color={C.gn}>
                + Déclarer un boîtier
              </Btn>
            </div>
          ) : undefined
        }
      />

      {error && (
        <Card style={{ marginBottom: 14, borderColor: `${C.rd}40` }}>
          <div style={{ color: C.rd, fontSize: 13 }}>⚠️ {error}</div>
        </Card>
      )}

      {loading && <div style={{ color: C.td, fontSize: 13 }}>Chargement…</div>}

      {!loading && jetsons.length === 0 && (
        <EmptyState icon="📡" text="Aucun boîtier dans la flotte." />
      )}

      {section('🟢 En service', 'liés à une machine', bound)}
      {section('🔵 Disponibles', 'alloués à une usine, en attente d’affectation', available)}
      {superAdmin && section('⚫ Pool plateforme', 'détectés ou déclarés, pas encore attribués', unallocated)}

      {/* ---- Déclaration d'un boîtier ---- */}
      <Modal
        title={created ? '✅ Boîtier déclaré' : '📡 Déclarer un boîtier'}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      >
        {created ? (
          <div>
            <div style={{ color: C.t, fontSize: 13, marginBottom: 14 }}>
              Le boîtier <b style={{ color: C.wh }}>{created.label ?? 'sans nom'}</b> fait désormais
              partie de la flotte.
            </div>
            <div style={{ background: C.s2, border: `1px solid ${C.am}40`, borderRadius: 10, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: C.td, marginBottom: 6 }}>MATRICULE — À FLASHER SUR LE BOÎTIER</div>
              <code style={{ fontSize: 14, color: C.am, wordBreak: 'break-all' }}>{created.matricule}</code>
            </div>
            <div style={{ fontSize: 11, color: C.td, marginBottom: 16 }}>
              C'est la seule chose à graver sur l'appareil. Le déplacer ensuite d'une machine ou
              d'une usine à l'autre ne demandera plus jamais d'y toucher.
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={() => navigator.clipboard?.writeText(created.matricule)} color={C.cy} variant="outline">
                Copier
              </Btn>
              <Btn onClick={() => setCreateOpen(false)} color={C.gn}>Terminé</Btn>
            </div>
          </div>
        ) : (
          <div>
            <Input label="Nom du boîtier (optionnel)" value={label} onChange={setLabel} placeholder="Jetson atelier 3" />
            <div style={{ fontSize: 11, color: C.td, marginBottom: 14 }}>
              {selectedCompanyId
                ? "Le boîtier sera alloué à la société sélectionnée."
                : "Sans société sélectionnée, le boîtier rejoint le pool plateforme — vous l'attribuerez ensuite."}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <Btn onClick={create} color={C.gn}>Déclarer</Btn>
              <Btn onClick={() => setCreateOpen(false)} color={C.td} variant="outline">Annuler</Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- Gestion d'un boîtier : allocation + affectation ---- */}
      <Modal
        title={target ? `⚙️ ${target.label ?? target.matricule.slice(0, 8)}` : ''}
        open={!!target}
        onClose={() => setTarget(null)}
        width={560}
      >
        {target && (
          <div>
            <div style={{ background: C.s2, borderRadius: 10, padding: 12, marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: C.td }}>MATRICULE (flashé)</div>
              <code style={{ fontSize: 12, color: C.t, wordBreak: 'break-all' }}>{target.matricule}</code>
              <div style={{ fontSize: 11, color: C.td, marginTop: 8 }}>
                {STATUS_LABEL[target.status]} • {target.online ? 'en ligne' : 'hors ligne'} •
                {' '}vu {timeAgo(target.lastHeartbeatAt ?? target.lastSeenAt)}
              </div>
            </div>

            {superAdmin && (
              <>
                <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>
                  🏭 Usine propriétaire
                </div>
                <Select
                  label="Société allouée"
                  value={target.companyId ?? ''}
                  onChange={v => act(() => api.post(`/jetsons/${target.id}/allocate`, { companyId: v || null }))}
                  options={[
                    { value: '', label: '— Pool plateforme —' },
                    ...companies.map(c => ({ value: c.id, label: c.name })),
                  ]}
                />
                <div style={{ fontSize: 11, color: C.td, marginTop: -8, marginBottom: 18 }}>
                  Détachez le boîtier de sa machine avant de le transférer : sinon une machine
                  serait surveillée par un appareil appartenant à une autre société.
                </div>
              </>
            )}

            <div style={{ fontSize: 12, color: C.cy, fontWeight: 700, marginBottom: 8 }}>
              ⚙️ Machine surveillée
            </div>

            {target.status === 'UNALLOCATED' ? (
              <div style={{ color: C.am, fontSize: 12, marginBottom: 16 }}>
                Ce boîtier n'appartient à aucune usine — allouez-le d'abord.
              </div>
            ) : (
              <>
                <Select
                  label="Machine"
                  value={target.machineId ?? ''}
                  onChange={v =>
                    act(() =>
                      v
                        ? api.post(`/jetsons/${target.id}/bind`, { machineId: v })
                        : api.post(`/jetsons/${target.id}/unbind`, {}),
                    )
                  }
                  options={[
                    { value: '', label: '— Aucune (boîtier disponible) —' },
                    ...bindableMachines(target).map(m => ({
                      value: m.id,
                      label: `${m.name}${m.zone ? ` — ${m.zone}` : ''}`,
                    })),
                  ]}
                />
                <div style={{ fontSize: 11, color: C.td, marginTop: -8, marginBottom: 16 }}>
                  Seules les machines de cette usine encore sans boîtier sont proposées. Changer de
                  machine ici <b>déplace</b> le boîtier — la machine quittée conserve tout son
                  historique.
                </div>
              </>
            )}

            <Btn onClick={() => setTarget(null)} color={C.td} variant="outline">Fermer</Btn>
          </div>
        )}
      </Modal>
    </div>
  )
}
