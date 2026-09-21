import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { C } from '../constants/colors'
import { Card } from '../components/ui/Card'
import { Divider } from '../components/ui/Divider'
import { StatCard } from '../components/ui/StatCard'
import { MlModelHealth } from './MlModelHealth'
import { api, withCompany } from '../services/apiClient'
import type { MlAccuracy } from '../types/domain'

/**
 * Résumé Analytics du dashboard — les quelques chiffres qu'on regarde avant
 * de décider s'il faut ouvrir la page complète.
 *
 * Il interroge le MÊME endpoint que la page Analytics (`/analytics/kpis`), avec
 * le même filtre société. Recalculer ces indicateurs côté front à partir des
 * listes déjà chargées aurait produit deux définitions du MTTR — une par
 * écran — qui divergeraient au premier ajustement.
 *
 * Fenêtre fixée à 30 jours : le dashboard n'a pas de sélecteur de période, et
 * l'afficher sans le dire laisserait croire à un total depuis toujours.
 */
export function DashboardAnalytics({
  selectedCompanyId,
  onOpenDetail,
  superAdmin = false,
}: {
  selectedCompanyId: string
  onOpenDetail: () => void
  /**
   * La santé du modèle est une question de PLATEFORME, pas de société : elle
   * n'a aucun sens pour un client, qui ne choisit pas le modèle et ne le
   * promeut pas. D'où le prédicat de rôle plutôt qu'une permission, comme pour
   * `/admin/companies`.
   */
  superAdmin?: boolean
}) {
  const [kpis, setKpis] = useState<any>(null)
  const [failed, setFailed] = useState(false)
  const [ml, setMl] = useState<MlAccuracy | null>(null)

  useEffect(() => {
    let cancelled = false
    const from = new Date()
    from.setDate(from.getDate() - 30)
    const params = new URLSearchParams({ from: from.toISOString().split('T')[0] })
    if (selectedCompanyId) params.set('companyId', selectedCompanyId)

    setKpis(null); setFailed(false)
    api.get(`/analytics/kpis?${params.toString()}`)
      .then(d => { if (!cancelled) setKpis(d) })
      .catch(() => { if (!cancelled) setFailed(true) })
    // Une réponse arrivée après un changement de société écraserait la bonne :
    // on ignore les résultats obsolètes.
    return () => { cancelled = true }
  }, [selectedCompanyId])

  /**
   * Requête SÉPARÉE, et conditionnée au rôle : un non-super-admin ne doit pas
   * même émettre l'appel. Un échec ici laisse `ml` à `null` et la carte
   * disparaît — la santé du modèle ne doit jamais empêcher les KPI de s'afficher.
   */
  useEffect(() => {
    if (!superAdmin) { setMl(null); return }
    let cancelled = false
    const from = new Date()
    from.setDate(from.getDate() - 30)

    setMl(null)
    api.get(withCompany(`/ml/accuracy?from=${from.toISOString()}`, selectedCompanyId))
      .then(d => { if (!cancelled) setMl(d) })
      .catch(() => { if (!cancelled) setMl(null) })
    return () => { cancelled = true }
  }, [selectedCompanyId, superAdmin])

  const s = kpis?.summary
  const chart = (kpis?.alertsByDay ?? []).slice(-14)

  return (
    <div>
      <Divider
        title="📈 ANALYTICS — 30 DERNIERS JOURS"
        hint="Résumé de la société affichée. « Voir tout le détail » ouvre la vue complète : filtres par période, zone, machine et technicien, performance par machine et par technicien, exports PDF et Excel."
      />

      {failed && (
        <Card style={{ borderColor: `${C.rd}40` }}>
          <div style={{ color: C.rd, fontSize: 13 }}>⚠️ Indicateurs indisponibles.</div>
        </Card>
      )}

      {!failed && !kpis && <div style={{ color: C.td, fontSize: 13 }}>Chargement des indicateurs…</div>}

      {!failed && s && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr 1fr' : `repeat(${ml ? 5 : 4}, 1fr)`, gap: 12, marginBottom: 14 }}>
            <StatCard label="Temps d'arrêt" value={`${s.totalDowntimeMinutes} min`} color={s.totalDowntimeMinutes > 480 ? C.rd : C.am} icon="⏱️" />
            <StatCard label="MTTR moyen" value={`${s.mttr} min`} color={s.mttr > 30 ? C.am : C.gn} icon="🔧" />
            <StatCard label="MTBF moyen" value={`${s.mtbf} j`} color={s.mtbf > 3 ? C.gn : C.am} icon="📅" />
            <StatCard label="Alertes" value={s.totalAlerts} color={C.cy} icon="📡" />
            {ml && <StatCard {...mlCard(ml)} />}
          </div>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
              <h3 style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>Alertes par jour</h3>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: 12, color: C.td, flexWrap: 'wrap' }}>
                <span>Tickets : <b style={{ color: C.wh }}>{s.totalTickets}</b></span>
                <span>Ouverts : <b style={{ color: s.openTickets > 0 ? C.am : C.gn }}>{s.openTickets}</b></span>
                <span>Incohérences : <b style={{ color: s.inconsistencies > 0 ? C.rd : C.gn }}>{s.inconsistencies}</b></span>
                {/* Seul accès à la vue complète depuis que l'entrée Analytics
                    a quitté le menu : il doit se lire comme une porte, pas
                    comme une décoration. */}
                <button
                  onClick={onOpenDetail}
                  style={{ background: `${C.cy}12`, border: `1px solid ${C.cy}55`, color: C.cy, borderRadius: 6, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                >
                  📊 Voir tout le détail →
                </button>
              </div>
            </div>

            {chart.length > 1 ? (
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                  <XAxis dataKey="day" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} />
                  <YAxis tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} />
                  <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                  <Line type="monotone" dataKey="count" stroke={C.cy} strokeWidth={2} dot={{ fill: C.cy, r: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ color: C.td, fontSize: 12, textAlign: 'center', padding: 24 }}>
                Pas assez de jours mesurés pour tracer une tendance.
              </div>
            )}
          </Card>

          {ml && <MlModelHealth data={ml} />}
        </>
      )}
    </div>
  )
}

/**
 * La carte « modèle » — ce qu'elle affiche et ce qu'elle refuse d'afficher.
 *
 * PAS d'exactitude. Le chiffre existe hors ligne (93,8 %) et il est presque
 * entièrement fait de vrais négatifs : le même modèle a un rappel de 4,3 %.
 * La tête de carte est donc la CALIBRATION — le taux d'alerte observé contre le
 * budget de 1 % que le seuil visait par construction. C'est le seul chiffre à la
 * fois toujours calculable et interprétable sans étiquette.
 *
 * Trois états doivent se lire sans mentir, et aucun ne doit ressembler à « tout
 * va bien » : scoring éteint, rien de scoré, budget inconnu.
 */
function mlCard(ml: MlAccuracy) {
  const main = ml.versions[0] ?? null
  const rate = main?.alertRate ?? null
  const expected = ml.model?.expectedAlertRate ?? null
  const label = 'Modèle ML · taux d’alerte'

  // « 0 % d'alertes » se lit comme un détecteur parfaitement calme. Quand rien
  // ne tourne, la valeur doit être un tiret, jamais un zéro.
  if (!ml.enabled) return { label, value: '—', color: C.td, icon: '🧠', trend: 'scoring ML désactivé' }
  if (rate === null) return { label, value: '—', color: C.td, icon: '🧠', trend: 'aucune fenêtre scorée' }

  const version = main?.modelVersion ?? 'version inconnue'
  // Sans budget de référence, un taux d'alerte n'est ni bon ni mauvais : on le
  // montre en neutre plutôt que d'inventer un jugement.
  if (expected === null) {
    return { label, value: pctLabel(rate), color: C.td, icon: '🧠', trend: `cible inconnue · ${version}` }
  }

  const color = rate <= expected * 2 ? C.gn : rate <= expected * 5 ? C.am : C.rd
  return {
    label,
    value: pctLabel(rate),
    color,
    icon: '🧠',
    trend: `cible ${pctLabel(expected, 1)} · ${version}`,
  }
}

// `max` n'est VOLONTAIREMENT pas passé à StatCard : la jauge fait un `parseInt`
// de la valeur, donc « 1,24 % » deviendrait 1 et s'afficherait comme 1 % de 100.
const pctLabel = (v: number, digits = 2) => `${(v * 100).toFixed(digits).replace('.', ',')} %`
