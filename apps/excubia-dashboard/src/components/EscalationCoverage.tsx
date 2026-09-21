import { useEffect, useState } from 'react'
import { C } from '../constants/colors'
import { api, apiErrorMessage, withCompany } from '../services/apiClient'
import { Badge } from './ui/Badge'

/**
 * Couverture d'escalade du parc.
 *
 * POURQUOI CET ENCART EXISTE. L'escalade est devenue le seul chemin de
 * notification, et une machine sans politique ne préviendra bientôt plus
 * personne — elle ne pourra même plus ouvrir d'ordre de réparation.
 *
 * Or l'étiquette d'apprentissage naît désormais à la **résolution** d'un ordre.
 * Une machine mal configurée cesse donc silencieusement d'alimenter le jeu de
 * données : la télémétrie continue d'arriver, les graphiques restent verts, et
 * on ne s'en aperçoit qu'en cherchant pourquoi le modèle n'apprend rien.
 *
 * Cet encart transforme ce silence en ligne rouge.
 */

interface CoverageRow {
  machineId: string
  machine: string
  zone: string | null
  company: string | null
  eventCount: number
  rule: string | null
  status: 'ok' | 'fallback' | 'missing'
}

interface Coverage {
  machines: CoverageRow[]
  total: number
  missing: number
  missingAndActive: number
  fallbackOnly: number
}

const nf = new Intl.NumberFormat('fr-FR')

export const EscalationCoverage = ({ selectedCompanyId }: { selectedCompanyId: string }) => {
  const [data, setData] = useState<Coverage | null>(null)
  const [error, setError] = useState('')
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    api.get(withCompany('/escalation/coverage', selectedCompanyId))
      .then(d => { setData(d); setError('') })
      .catch(e => setError(apiErrorMessage(e)))
  }, [selectedCompanyId])

  if (error) return <div style={{ color: C.rd, fontSize: 12 }}>⚠️ {error}</div>
  if (!data) return <div style={{ color: C.td, fontSize: 12 }}>Chargement…</div>

  // Tout va bien : une ligne verte, pas un tableau. Un écran qui affiche
  // toujours quelque chose finit par ne plus être lu.
  if (data.missing === 0 && data.fallbackOnly === 0) {
    return (
      <div style={{ color: C.gn, fontSize: 12.5 }}>
        ✅ Les {data.total} machines ont leur politique d'escalade.
      </div>
    )
  }

  const problemes = data.machines.filter(m => m.status !== 'ok')
  const visibles = showAll ? data.machines : problemes

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        {data.missingAndActive > 0 && (
          <Badge text={`🔴 ${data.missingAndActive} machine(s) active(s) sans politique`} color={C.rd} />
        )}
        {data.missing - data.missingAndActive > 0 && (
          <Badge text={`${data.missing - data.missingAndActive} sans politique (silencieuse)`} color={C.am} />
        )}
        {data.fallbackOnly > 0 && (
          <Badge text={`${data.fallbackOnly} sur règle par défaut`} color={C.am} />
        )}
        <button
          onClick={() => setShowAll(v => !v)}
          style={{ background: 'none', border: 'none', color: C.cy, fontSize: 11, cursor: 'pointer', marginLeft: 'auto' }}
        >
          {showAll ? 'Voir seulement les problèmes' : `Voir les ${data.total} machines`}
        </button>
      </div>

      {data.missingAndActive > 0 && (
        <div style={{
          background: `${C.rd}14`, border: `1px solid ${C.rd}55`, borderRadius: 8,
          padding: '9px 11px', marginBottom: 10, color: C.t, fontSize: 12, lineHeight: 1.5,
        }}>
          Ces machines <strong style={{ color: C.wh }}>produisent de la télémétrie</strong> mais
          aucune règle ne leur correspond. En cas de panne, <strong style={{ color: C.wh }}>personne
          ne sera prévenu</strong> — et aucune étiquette d'apprentissage ne sera produite,
          puisqu'elle naît à la résolution d'un ordre.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {visibles.map(m => {
          const couleur = m.status === 'missing' ? C.rd : m.status === 'fallback' ? C.am : C.gn
          return (
            <div
              key={m.machineId}
              style={{
                display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap',
                padding: '7px 10px', borderRadius: 7, background: C.s2,
                borderLeft: `3px solid ${couleur}`,
              }}
            >
              <span style={{ color: C.wh, fontSize: 13, fontWeight: 600, minWidth: 110 }}>{m.machine}</span>
              <span style={{ color: C.td, fontSize: 11, minWidth: 90 }}>{m.zone ?? '—'}</span>
              {m.company && <span style={{ color: C.td, fontSize: 11 }}>{m.company}</span>}
              <span style={{ color: m.eventCount > 0 ? C.cy : C.td, fontSize: 11 }}>
                {m.eventCount > 0 ? `${nf.format(m.eventCount)} relevés` : 'silencieuse'}
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 11.5, color: couleur }}>
                {m.status === 'ok' && `✓ ${m.rule}`}
                {m.status === 'fallback' && '⚠️ règle par défaut seulement'}
                {m.status === 'missing' && '✗ aucune politique'}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
