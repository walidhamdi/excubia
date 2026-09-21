import { useEffect, useMemo, useRef, useState } from 'react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { C } from '../constants/colors'
import { Badge } from './ui/Badge'
import { Card } from './ui/Card'
import { EmptyState } from './ui/EmptyState'
import { apiErrorMessage } from '../services/apiClient'
import { fetchDowntimeCurrent, fetchDowntimeSpans, fetchDowntimeSummary } from '../services/downtime'
import type {
  DowntimeCurrent, DowntimeSummary, MachineStateCategory, DowntimeSpan,
} from '../types/domain'

/**
 * Le temps d'arrêt d'une machine, tel que le serveur le mesure.
 *
 * ═══ POURQUOI LES DEUX DISPONIBILITÉS SONT AFFICHÉES ═══
 *
 * `availabilityObserved` rapporte la marche au temps RÉELLEMENT MESURÉ ;
 * `availabilityWallClock` la rapporte à la fenêtre entière. Sur des données
 * réelles elles diffèrent d'un facteur 2 à 8 — l'écart, c'est tout ce que
 * personne n'a observé. N'en montrer qu'une, c'est choisir à la place du
 * lecteur laquelle des deux questions il se posait. Elles sont donc toujours
 * côte à côte, avec leur DÉNOMINATEUR écrit dessous : sans lui, deux
 * pourcentages qui se contredisent ne sont qu'un bug apparent.
 */

const ORDER: MachineStateCategory[] = [
  'RUNNING', 'IDLE', 'ERROR', 'PLANNED_STOP', 'SLEEP', 'TELEMETRY_LOSS',
]

const CATEGORY: Record<MachineStateCategory, { label: string; color: string }> = {
  RUNNING: { label: 'En marche', color: C.gn },
  IDLE: { label: "À l'arrêt", color: C.am },
  ERROR: { label: 'En panne', color: C.rd },
  PLANNED_STOP: { label: 'Arrêt planifié', color: '#6366f1' },
  SLEEP: { label: 'Sommeil', color: C.pu },
  // Gris, et non rouge : le boîtier s'est tu, ce qui n'est pas une panne.
  TELEMETRY_LOSS: { label: 'Télémétrie perdue', color: C.td },
}

/** Le temps que rien ne décrit. Ce n'est NI de la marche NI de l'arrêt. */
const UNOBSERVED = { key: '__unobserved', label: 'Non observé', color: C.s3 }

const REASON_SOURCE: Record<string, string> = {
  PLANNED_STOP: 'Arrêt planifié', SLEEP: 'Sommeil', TECHNICIAN: 'Technicien',
  INHERITED: 'Hérité', UNRESOLVED: 'Non élucidé',
}

const meta = (key: string) =>
  key === UNOBSERVED.key
    ? { label: UNOBSERVED.label, color: UNOBSERVED.color }
    : CATEGORY[key as MachineStateCategory] ?? { label: key, color: C.td }

const fmtDur = (sec: number): string => {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/** `—` et non `0 %` : une disponibilité nulle est une MESURE, pas une absence. */
const fmtPct = (r: number | null): string => (r === null ? '—' : `${(r * 100).toFixed(1)} %`)

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const RANGES = [{ label: '24 h', hours: 24 }, { label: '7 j', hours: 168 }, { label: '30 j', hours: 720 }]

const tile = (accent: string) => ({
  background: C.s2, borderRadius: 8, padding: 10, borderTop: `2px solid ${accent}`,
})
const microLabel = {
  color: C.td, fontSize: 9, fontWeight: 600, textTransform: 'uppercase' as const, letterSpacing: 1,
}

export function MachineDowntimePanel({ machineId, onSummary }: {
  machineId: string
  /**
   * Remonte le résumé au parent, pour qu'il affiche le même chiffre sans
   * refaire la requête. Deux appels donneraient deux fenêtres légèrement
   * décalées — donc deux totaux qui se contredisent à l'écran.
   */
  onSummary?: (s: DowntimeSummary | null) => void
}) {
  // Lu par référence : le parent passe presque toujours une lambda, dont
  // l'identité change à chaque rendu. La mettre en dépendance de l'effet
  // relancerait la requête indéfiniment.
  const onSummaryRef = useRef(onSummary)
  onSummaryRef.current = onSummary

  const [hours, setHours] = useState(24)
  const [spans, setSpans] = useState<DowntimeSpan[] | null>(null)
  const [summary, setSummary] = useState<DowntimeSummary | null>(null)
  const [win, setWin] = useState<{ from: number; to: number } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const [current, setCurrent] = useState<DowntimeCurrent | null>(null)
  const [currentAt, setCurrentAt] = useState(0)
  const [currentError, setCurrentError] = useState('')
  // Force un rendu par seconde pour faire avancer `sinceSec` entre deux sondages.
  const [, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError(''); setSummary(null); setSpans(null)

    // LA BORNE HAUTE N'EST PAS « MAINTENANT ».
    //
    // Les périodes sont datées par l'horloge du CAPTEUR. Une télémétrie rejouée
    // — banc de démonstration, réimport — porte donc des dates qui peuvent
    // dépasser l'horloge locale, et le serveur tronque tout ce qui passe `to`.
    // Caler `to` sur `now` masquerait la fin du relevé sans rien dire.
    //
    // D'où une SONDE : une seule période, la plus récemment ouverte — la route
    // trie par `startedAt` décroissant — qui donne l'extrémité du relevé. Une
    // machine n'a qu'une période ouverte à la fois et les périodes se suivent,
    // donc la dernière commencée est aussi la dernière terminée.
    fetchDowntimeSpans({
      machineId,
      from: new Date(Date.now() - hours * 3_600_000),
      to: new Date(Date.now() + 365 * 86_400_000),
      limit: 1,
    })
      .then(async probe => {
        if (cancelled) return
        const latest = probe.length > 0
          ? (probe[0].endedAt !== null ? new Date(probe[0].endedAt).getTime() : Date.now())
          : 0
        // Fenêtre ancrée sur `to` et non sur `now` : `periodSec` vaut alors
        // exactement la plage demandée, donc les deux disponibilités restent
        // comparables d'une plage à l'autre.
        const to = Math.max(Date.now(), latest)
        const from = to - hours * 3_600_000

        // Les périodes sont RELUES sur la fenêtre définitive plutôt que filtrées
        // à partir de la sonde : dès que le relevé dépasse l'horloge locale, ce
        // `from` est ANTÉRIEUR à celui de la sonde, et la bande de temps aurait
        // affiché moins de périodes que le résumé n'en compte.
        const [rows, s] = await Promise.all([
          fetchDowntimeSpans({ machineId, from: new Date(from), to: new Date(to), limit: 1000 }),
          fetchDowntimeSummary({ machineId, from: new Date(from), to: new Date(to) }),
        ])
        if (cancelled) return
        setSpans(rows)
        setWin({ from, to })
        setSummary(s)
        onSummaryRef.current?.(s)
      })
      .catch(e => { if (!cancelled) setError(apiErrorMessage(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [machineId, hours])

  // L'état courant vit sur une AUTRE permission (`machine:read` contre
  // `analytics:read`). Son échec est donc gardé à part : un 403 ici ne doit pas
  // vider un résumé qui, lui, a répondu.
  useEffect(() => {
    let cancelled = false
    const load = () => fetchDowntimeCurrent(machineId)
      .then(c => { if (!cancelled) { setCurrent(c); setCurrentAt(Date.now()); setCurrentError('') } })
      .catch(e => { if (!cancelled) setCurrentError(apiErrorMessage(e)) })
    void load()
    const id = setInterval(() => { void load() }, 15_000)
    return () => { cancelled = true; clearInterval(id) }
  }, [machineId])

  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000)
    return () => clearInterval(id)
  }, [])

  // On repart du compte du SERVEUR et on y ajoute le temps écoulé depuis la
  // réponse, plutôt que de recalculer depuis `startedAt` : l'horloge du
  // navigateur peut dériver de plusieurs minutes de celle du serveur.
  const since = current?.sinceSec != null
    ? current.sinceSec + Math.max(0, Math.round((Date.now() - currentAt) / 1000))
    : null

  const stack = useMemo(() => {
    if (summary === null) return null
    const row: Record<string, number | string> = { name: 'p' }
    const keys: string[] = []
    for (const c of [...summary.byCategory].sort(
      (a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category),
    )) {
      if (c.sec <= 0) continue
      row[c.category] = c.sec
      keys.push(c.category)
    }
    if (summary.unobservedSec > 0) {
      row[UNOBSERVED.key] = summary.unobservedSec
      keys.push(UNOBSERVED.key)
    }
    return { row, keys }
  }, [summary])

  if (loading) {
    return (
      <Card style={{ marginBottom: 20 }}>
        <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600 }}>⏱️ Temps d'arrêt</h3>
        <div style={{ color: C.td, fontSize: 12, padding: 20, textAlign: 'center' }}>Chargement…</div>
      </Card>
    )
  }

  if (error !== '') {
    return (
      <Card style={{ marginBottom: 20 }}>
        <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 10 }}>⏱️ Temps d'arrêt</h3>
        <div style={{ color: C.am, fontSize: 12, background: `${C.am}15`, border: `1px solid ${C.am}25`, borderRadius: 6, padding: 10 }}>
          {error}
        </div>
      </Card>
    )
  }

  const hasSpans = spans !== null && spans.length > 0

  return (
    <Card style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600 }}>⏱️ Temps d'arrêt</h3>
          {win !== null && (
            <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>
              {new Date(win.from).toLocaleString()} → {new Date(win.to).toLocaleString()}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {RANGES.map(r => (
            <button key={r.hours} onClick={() => setHours(r.hours)}
              style={{
                background: hours === r.hours ? `${C.cy}15` : C.s2,
                border: `1px solid ${hours === r.hours ? `${C.cy}25` : C.b}`,
                color: hours === r.hours ? C.cy : C.td,
                borderRadius: 6, padding: '4px 12px', fontSize: 11, fontWeight: 700,
                cursor: 'pointer', fontFamily: 'inherit',
              }}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── État courant + les DEUX disponibilités ───────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr 1fr' : 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
        <div style={tile(current?.span ? meta(current.span.category).color : C.td)}>
          <div style={microLabel}>État actuel</div>
          {currentError !== '' ? (
            <div style={{ color: C.td, fontSize: 12, marginTop: 6 }} title={currentError}>Indisponible</div>
          ) : current?.span ? (
            <>
              <div style={{ marginTop: 6 }}>
                <Badge text={meta(current.span.category).label} color={meta(current.span.category).color} />
              </div>
              <div style={{ color: C.t, fontSize: 12, fontWeight: 600, marginTop: 6 }}>
                depuis {since !== null ? fmtDur(since) : '—'}
              </div>
            </>
          ) : (
            // `span: null` est un ÉTAT — la machine n'a jamais émis, ou sa
            // période a été refermée sans être rouverte. Écrire « à l'arrêt »
            // serait une affirmation que l'on n'a pas.
            <div style={{ color: C.td, fontSize: 12, marginTop: 8 }} title="Aucune période ouverte : la machine n'a jamais émis, ou sa période a été refermée sans être rouverte.">
              Aucune période ouverte
            </div>
          )}
        </div>

        <div style={tile(C.gn)}>
          <div style={microLabel}>Dispo. observée</div>
          <div style={{ color: C.gn, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
            {fmtPct(summary?.availabilityObserved ?? null)}
          </div>
          <div style={{ color: C.td, fontSize: 9, marginTop: 4 }}>
            sur {fmtDur((summary?.observedSec ?? 0) - (summary?.byCategory.find(c => c.category === 'TELEMETRY_LOSS')?.sec ?? 0))} mesurées
          </div>
        </div>

        <div style={tile(C.am)}>
          <div style={microLabel}>Dispo. horloge murale</div>
          <div style={{ color: C.am, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
            {fmtPct(summary?.availabilityWallClock ?? null)}
          </div>
          <div style={{ color: C.td, fontSize: 9, marginTop: 4 }}>
            sur {fmtDur(summary?.periodSec ?? 0)} de période
          </div>
        </div>

        <div style={tile(C.td)}>
          <div style={microLabel}>Non observé</div>
          <div style={{ color: C.t, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
            {fmtDur(summary?.unobservedSec ?? 0)}
          </div>
          <div style={{ color: C.td, fontSize: 9, marginTop: 4 }}>
            {summary && summary.periodSec > 0
              ? `${((summary.unobservedSec / summary.periodSec) * 100).toFixed(0)} % de la période`
              : '—'}
          </div>
        </div>
      </div>

      {summary !== null && summary.availabilityObserved !== null && summary.availabilityWallClock !== null && (
        <div style={{ background: `${C.cy}08`, border: `1px solid ${C.cy}20`, borderRadius: 6, padding: '8px 10px', marginBottom: 14, color: C.t, fontSize: 11, lineHeight: 1.5 }}>
          Les deux chiffres décrivent la même machine sur deux dénominateurs différents —
          le temps mesuré d'un côté, la fenêtre entière de l'autre. L'écart, c'est{' '}
          <strong style={{ color: C.wh }}>{fmtDur(summary.unobservedSec)}</strong> que rien ne décrit.
        </div>
      )}

      {!hasSpans ? (
        <EmptyState icon="⏱️" text="Aucune période d'état sur cette fenêtre" />
      ) : (
        <>
          {/* ── Répartition ──────────────────────────────────────────────── */}
          {stack !== null && stack.keys.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ ...microLabel, marginBottom: 6 }}>Répartition de la période</div>
              <ResponsiveContainer width="100%" height={44}>
                <BarChart data={[stack.row]} layout="vertical" margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                  <XAxis type="number" hide domain={[0, summary?.periodSec ?? 'dataMax']} />
                  <YAxis type="category" dataKey="name" hide />
                  <Tooltip
                    cursor={{ fill: 'transparent' }}
                    contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }}
                    formatter={(v, k) => [fmtDur(Number(v)), meta(String(k)).label]}
                  />
                  {stack.keys.map((k, i) => (
                    <Bar key={k} dataKey={k} stackId="a" fill={meta(k).color}
                      radius={i === 0 ? [4, 0, 0, 4] : i === stack.keys.length - 1 ? [0, 4, 4, 0] : undefined} />
                  ))}
                </BarChart>
              </ResponsiveContainer>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                {stack.keys.map(k => {
                  const sec = Number(stack.row[k] ?? 0)
                  const pct = summary && summary.periodSec > 0 ? (sec / summary.periodSec) * 100 : 0
                  const spanCount = summary?.byCategory.find(c => c.category === k)?.spans
                  return (
                    <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: meta(k).color, display: 'inline-block' }} />
                      <span style={{ color: C.t, fontSize: 11 }}>{meta(k).label}</span>
                      <span style={{ color: C.wh, fontSize: 11, fontWeight: 700 }}>{fmtDur(sec)}</span>
                      <span style={{ color: C.td, fontSize: 10 }}>
                        {pct.toFixed(1)} %{spanCount !== undefined ? ` · ${spanCount} pér.` : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* ── Ligne de temps ───────────────────────────────────────────── */}
          {win !== null && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ ...microLabel, marginBottom: 6 }}>Ligne de temps</div>
              {/*
                Le FOND de la piste représente le non-observé : les trous entre
                périodes restent donc visibles tels quels, au lieu d'être
                comblés par la période voisine. Les hachures disent « rien n'a
                été mesuré ici », ce qu'un aplat laisserait lire « à l'arrêt ».
              */}
              <div style={{
                position: 'relative', height: 30, borderRadius: 6, overflow: 'hidden',
                border: `1px solid ${C.b}`,
                background: `repeating-linear-gradient(45deg, ${C.s2}, ${C.s2} 5px, ${C.s3} 5px, ${C.s3} 10px)`,
              }}>
                {spans.map(s => {
                  const start = Math.max(new Date(s.startedAt).getTime(), win.from)
                  const end = Math.min(s.endedAt ? new Date(s.endedAt).getTime() : Date.now(), win.to)
                  const total = win.to - win.from
                  if (total <= 0 || end <= start) return null
                  const m = meta(s.category)
                  const dur = (end - start) / 1000
                  return (
                    <div key={s.id}
                      title={`${m.label} — ${fmtDur(dur)}\n${new Date(s.startedAt).toLocaleString()} → ${s.endedAt ? new Date(s.endedAt).toLocaleString() : 'en cours'}${s.closedByRecovery ? '\n⚠ durée = borne haute (période refermée au redémarrage)' : ''}${s.reasonCode ? `\nMotif : ${s.reasonCode}` : ''}`}
                      style={{
                        position: 'absolute', top: 0, bottom: 0,
                        left: `${((start - win.from) / total) * 100}%`,
                        width: `${Math.max(((end - start) / total) * 100, 0.25)}%`,
                        background: m.color,
                        // Une durée qui est une BORNE et non une mesure est
                        // signalée, sans quoi elle s'additionnerait aux autres
                        // comme si elle avait été observée.
                        borderTop: s.closedByRecovery ? `2px dashed ${C.wh}` : undefined,
                      }} />
                  )
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, color: C.td, fontSize: 9 }}>
                <span>{clock(win.from)}</span>
                <span>{clock((win.from + win.to) / 2)}</span>
                <span>{clock(win.to)}</span>
              </div>
            </div>
          )}

          {/* ── Motifs ───────────────────────────────────────────────────── */}
          {summary !== null && summary.byReason.length > 0 && (
            <div>
              <div style={{ ...microLabel, marginBottom: 6 }}>Motifs d'arrêt</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {summary.byReason.map((r, i) => {
                  const top = summary.byReason[0].sec || 1
                  return (
                    <div key={`${r.reasonSource ?? 'x'}-${r.reasonCode ?? 'x'}-${i}`}
                      style={{ background: C.s2, borderRadius: 6, padding: '6px 10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ color: C.t, fontSize: 11 }}>
                          {r.reasonSource !== null ? REASON_SOURCE[r.reasonSource] ?? r.reasonSource : 'Sans motif'}
                          {r.reasonCode !== null && (
                            <span style={{ color: C.td }}> · {r.reasonCode}</span>
                          )}
                        </span>
                        <span style={{ color: C.wh, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {fmtDur(r.sec)} <span style={{ color: C.td, fontWeight: 400 }}>· {r.spans} pér.</span>
                        </span>
                      </div>
                      <div style={{ height: 3, background: C.b, borderRadius: 2, marginTop: 5, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${(r.sec / top) * 100}%`, background: C.am }} />
                      </div>
                    </div>
                  )
                })}
              </div>
              {/*
                `UNRESOLVED` n'est pas un trou : c'est une RÉPONSE — on a
                cherché, on ne sait pas. La distinguer d'un motif absent évite
                de reposer la question au technicien un mois après les faits.
              */}
              <div style={{ color: C.td, fontSize: 9, marginTop: 6, lineHeight: 1.5 }}>
                « Non élucidé » signifie que le motif a été cherché et n'existe pas —
                à distinguer d'un motif simplement pas encore renseigné.
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
