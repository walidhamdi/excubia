import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { C } from '../constants/colors'
import { Card } from './ui/Card'
import { EmptyState } from './ui/EmptyState'
import type { MlAccuracy } from '../types/domain'

const pct = (v: number | null, digits = 2) =>
  v === null ? '—' : `${(v * 100).toFixed(digits).replace('.', ',')} %`

const num = (v: number | null) => (v === null ? '—' : v.toLocaleString('fr-FR'))

const score = (v: number | null) => (v === null ? '—' : v.toFixed(4).replace('.', ','))

const Badge = ({ text, color }: { text: string; color: string }) => (
  <span style={{ background: `${color}12`, border: `1px solid ${color}55`, color, borderRadius: 6, padding: '3px 9px', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
    {text}
  </span>
)

const Figure = ({ label, value, color }: { label: string; value: string; color?: string }) => (
  <div>
    <div style={{ color: C.td, fontSize: 10, textTransform: 'uppercase' as const, letterSpacing: 1.2, fontWeight: 600, marginBottom: 4 }}>{label}</div>
    <div style={{ color: color ?? C.wh, fontSize: 18, fontWeight: 700 }}>{value}</div>
  </div>
)

/**
 * La santé du modèle ML, pour un SUPER_ADMIN.
 *
 * ═══ POURQUOI CETTE CARTE N'AFFICHE PAS DE « PRÉCISION » ═══
 *
 * Le chiffre flatteur existe : le harnais hors ligne mesure 93,8 % d'exactitude.
 * Il est presque entièrement fait de VRAIS NÉGATIFS — le même modèle a un rappel
 * de 4,3 %. L'afficher rassurerait sur un détecteur qui laisse passer la plupart
 * des défauts, ce qui est le contraire du service rendu par cet écran.
 *
 * Ce qui est affiché à la place se tient sur trois pieds :
 *   1. CALIBRATION — taux d'alerte observé contre le budget de 1 % que le seuil
 *      visait par construction. Toujours calculable, sans aucune étiquette.
 *   2. DISTRIBUTION — où tombent les scores par rapport au seuil.
 *   3. ÉPISODES ÉTIQUETÉS — rappel sur les épisodes qu'un humain a tranchés,
 *      avec le biais annoncé plutôt que caché.
 */
export function MlModelHealth({ data }: { data: MlAccuracy }) {
  const { model, coverage, episodes } = data
  // La version qui porte le plus de fenêtres : celle qu'on regarde par défaut.
  const main = data.versions[0] ?? null
  const expected = model?.expectedAlertRate ?? null

  // Vert tant qu'on reste dans le double du budget, ambre jusqu'au quintuple,
  // rouge au-delà. Gris quand le budget est inconnu : sans référence, un taux
  // d'alerte n'est ni bon ni mauvais, et le colorer serait un jugement inventé.
  const rate = main?.alertRate ?? null
  const tone =
    rate === null || expected === null
      ? C.td
      : rate <= expected * 2
        ? C.gn
        : rate <= expected * 5
          ? C.am
          : C.rd

  const histogram = (main?.scoreDistribution.buckets ?? []).map(b => ({
    score: b.from.toFixed(2),
    mid: (b.from + b.to) / 2,
    count: b.count,
  }))

  return (
    <Card style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <h3 style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>🧠 Santé du modèle</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {/* Le mode est RENDU par le serveur, jamais supposé : une pastille
              « SHADOW » en dur continuerait de rassurer le lendemain de la
              promotion en `active`, au seul moment où la question compte. */}
          <Badge text={data.mode === 'active' ? 'ACTIF — ouvre des ordres' : 'OMBRE — n’ouvre rien'} color={data.mode === 'active' ? C.am : C.cy} />
          {model && <Badge text={model.version} color={C.pu} />}
          {model?.trainedOn && model.trainedOn !== 'real' && (
            <Badge text={`entraîné sur données ${model.trainedOn === 'synthetic' ? 'synthétiques' : model.trainedOn}`} color={C.am} />
          )}
          {!data.sidecarReachable && <Badge text="sidecar injoignable" color={C.rd} />}
        </div>
      </div>

      {!data.enabled && (
        <div style={{ color: C.am, fontSize: 12, marginBottom: 14 }}>
          ⚠️ Le scoring ML est désactivé (<code>ML_SCORING_ENABLED</code>). Les chiffres
          ci-dessous portent sur ce qui a été enregistré avant l'arrêt, pas sur aujourd'hui.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr 1fr' : 'repeat(5, 1fr)', gap: 14, marginBottom: 16 }}>
        <Figure label="Fenêtres scorées" value={num(main?.scoredWindows ?? 0)} />
        <Figure label="Taux d'alerte" value={pct(rate)} color={tone} />
        <Figure label="Budget visé" value={pct(expected, 1)} />
        <Figure label="Seuil" value={score(main?.threshold ?? model?.threshold ?? null)} />
        <Figure label="Couverture" value={pct(coverage.scoredRate, 1)} />
      </div>

      {coverage.unscoredWindows > 0 && (
        <div style={{ color: C.td, fontSize: 12, marginBottom: 14 }}>
          {num(coverage.unscoredWindows)} fenêtre(s) écrite(s) SANS score — le sidecar était
          injoignable. Un trou avoué, pas un score inventé.
          {coverage.bootstrapWindows > 0 && ` ${num(coverage.bootstrapWindows)} en amorçage (pas encore de référence).`}
        </div>
      )}

      {/* ── Épisodes étiquetés ─────────────────────────────────────────── */}
      <div style={{ borderTop: `1px solid ${C.b}`, paddingTop: 14, marginBottom: 14 }}>
        <div style={{ color: C.wh, fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
          Épisodes étiquetés par un humain
        </div>

        {episodes.labelledEpisodes === 0 ? (
          <EmptyState
            icon="🏷️"
            text={
              episodes.pendingEpisodes > 0
                ? `${episodes.pendingEpisodes} épisode(s) ouvert(s) attendent une réponse — sans étiquette, ni rappel ni précision ne sont mesurables.`
                : "Aucun épisode étiqueté sur la période — sans étiquette, ni rappel ni précision ne sont mesurables."
            }
          />
        ) : (
          <>
            {/* Ouverts par la RÈGLE : vérité terrain indépendante du modèle,
                donc la seule qui puisse donner un rappel. */}
            {episodes.rule.labelled > 0 && (
              <>
                <div style={{ color: C.td, fontSize: 11, marginBottom: 6 }}>
                  Ouverts par le détecteur à seuils — indépendants du modèle
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr 1fr' : 'repeat(3, 1fr)', gap: 14, marginBottom: 12 }}>
                  <Figure
                    label="Défauts réels vus par le modèle"
                    value={`${num(episodes.rule.detectedByModel)} / ${num(episodes.rule.realFaults)}`}
                    color={episodes.rule.recall === null ? C.td : episodes.rule.recall >= 0.5 ? C.gn : C.am}
                  />
                  <Figure
                    label="Avance médiane"
                    value={episodes.rule.medianLeadTimeMin === null ? '—' : `${Math.round(episodes.rule.medianLeadTimeMin)} min`}
                  />
                  <Figure
                    label="Aussi en alerte sur fausses alertes"
                    value={`${num(episodes.rule.falseAlarmsAlsoFlagged)} / ${num(episodes.rule.falseAlarms)}`}
                  />
                </div>
              </>
            )}

            {/* Ouverts par le MODÈLE : l'humain répond sur une alerte du
                modèle, donc c'est un retour direct sur ses positifs. */}
            {episodes.model.labelled > 0 && (
              <>
                <div style={{ color: C.td, fontSize: 11, marginBottom: 6 }}>
                  Ouverts par le modèle — retour direct sur ses propres alertes
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr 1fr' : 'repeat(3, 1fr)', gap: 14, marginBottom: 12 }}>
                  <Figure
                    label="Précision"
                    value={pct(episodes.model.precision)}
                    color={episodes.model.precision === null ? C.td : episodes.model.precision >= 0.5 ? C.gn : C.am}
                  />
                  <Figure label="Défauts réels confirmés" value={num(episodes.model.realFaults)} />
                  <Figure label="Fausses alertes" value={num(episodes.model.falseAlarms)} />
                </div>
              </>
            )}
          </>
        )}

        {/* TOUJOURS rendu, même sans épisode : c'est la phrase qui empêche de
            lire les chiffres ci-dessus pour ce qu'ils ne sont pas. Et la liste
            vient du SERVEUR — elle rétrécit d'elle-même quand une métrique
            devient mesurable, au lieu de mentir dans un sens ou dans l'autre. */}
        <div style={{ color: C.td, fontSize: 11, lineHeight: 1.6, background: `${C.am}08`, border: `1px solid ${C.am}30`, borderRadius: 8, padding: '10px 12px' }}>
          ⚠️ <b style={{ color: C.am }}>Non calculable{episodes.notComputable.length > 1 ? 's' : ''} : {episodes.notComputable.join(', ')}.</b>{' '}
          {episodes.caveat}
        </div>
      </div>

      {/* ── Distribution des scores ────────────────────────────────────── */}
      {histogram.length > 1 ? (
        <>
          <div style={{ color: C.wh, fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
            Distribution des scores{main?.modelVersion ? ` — ${main.modelVersion}` : ''}
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={histogram}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
              <XAxis dataKey="score" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} />
              <YAxis tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} />
              <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
              <Bar dataKey="count" fill={C.cy} radius={[4, 4, 0, 0]} />
              {/* La ligne de seuil vient de la MÊME version que les barres : les
                  colonnes `threshold` sont copiées par ligne précisément pour
                  qu'un changement de modèle ne superpose pas d'anciens scores à
                  une nouvelle ligne de seuil. */}
              {main?.threshold != null && (
                <ReferenceLine
                  x={histogram.reduce((best, b) => (Math.abs(b.mid - main.threshold!) < Math.abs(best.mid - main.threshold!) ? b : best), histogram[0]).score}
                  stroke={C.rd}
                  strokeDasharray="4 4"
                  label={{ value: 'seuil', fill: C.rd, fontSize: 10, position: 'top' }}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
          <div style={{ color: C.td, fontSize: 11, marginTop: 8 }}>
            p50 {score(main?.scoreDistribution.p50 ?? null)} · p90 {score(main?.scoreDistribution.p90 ?? null)} ·
            p99 {score(main?.scoreDistribution.p99 ?? null)} · max {score(main?.scoreDistribution.max ?? null)}
          </div>
        </>
      ) : (
        <EmptyState icon="📊" text="Pas assez de fenêtres scorées pour tracer une distribution." />
      )}

      {/* ── Versions comparées ─────────────────────────────────────────── */}
      {data.versions.length > 1 && (
        <div style={{ borderTop: `1px solid ${C.b}`, paddingTop: 14, marginTop: 14 }}>
          <div style={{ color: C.wh, fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Par version</div>
          {data.versions.map(v => (
            <div key={v.modelVersion ?? 'sans-version'} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, color: C.t, padding: '6px 0', borderBottom: `1px solid ${C.b}55` }}>
              {/* Une fenêtre écrite pendant une panne du sidecar n'appartient à
                  aucune version : la replier sur la version courante
                  inventerait une provenance. */}
              <span style={{ color: v.modelVersion ? C.wh : C.td }}>{v.modelVersion ?? 'sans version (sidecar injoignable)'}</span>
              <span>{num(v.scoredWindows)} fenêtres · {num(v.alerts)} alertes · <b style={{ color: C.wh }}>{pct(v.alertRate)}</b></span>
            </div>
          ))}
        </div>
      )}

      {model?.measuredDetection && (
        <div style={{ borderTop: `1px solid ${C.b}`, paddingTop: 14, marginTop: 14 }}>
          <div style={{ color: C.wh, fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            Détection mesurée hors ligne
          </div>
          {/* La prose du manifest, servie telle quelle. « 0/17 fenêtres » porte
              le résultat ; un pourcentage arrondi le perdrait. */}
          <div style={{ color: C.td, fontSize: 11, marginBottom: 8 }}>
            Trois épisodes construits à la main sur données synthétiques. Ce n'est PAS un rappel.
          </div>
          {Object.entries(model.measuredDetection).map(([name, result]) => (
            <div key={name} style={{ fontSize: 11, color: C.t, padding: '3px 0' }}>
              <b style={{ color: C.wh }}>{name}</b> — {result}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
