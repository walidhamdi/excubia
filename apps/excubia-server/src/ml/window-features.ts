/**
 * Les huit nombres, traduits ligne à ligne de `excubia_ml/windows.py` et
 * `excubia_ml/features.py`.
 *
 * Ce fichier est une TRADUCTION, pas une réécriture. Chaque choix numérique
 * ci-dessous existe parce que la version Python le fait ainsi, et une
 * divergence d'un ULP suffit à faire dériver un score. La preuve n'est pas
 * dans la relecture : elle est dans `window-features.spec.ts`, qui rejoue les
 * vecteurs produits par le vrai pipeline Python.
 *
 * Rien ici ne fait d'entrée/sortie et rien n'a d'état. Le tampon glissant vit
 * dans `current-window-buffer.ts`.
 */

/** Durée d'une fenêtre, secondes. `windows.py:WINDOW_SECONDS`. */
export const WINDOW_SECONDS = 60.0;
/** Pas de glissement — recouvrement de 83 %. `windows.py:STEP_SECONDS`. */
export const STEP_SECONDS = 10.0;
/** Minimum de relevés sur les ~30 attendus. `windows.py:MIN_POINTS`. */
export const MIN_POINTS = 25;
/** Au-delà, la continuité du processus est rompue. `windows.py:MAX_GAP_SECONDS`. */
export const MAX_GAP_SECONDS = 5.0;

/**
 * L'ordre est POSITIONNEL dans le modèle : la colonne 6 doit être `slope` des
 * deux côtés du réseau, sinon chaque score est faux pendant que chaque requête
 * renvoie 200.
 */
export const FEATURE_COLUMNS = [
  'mean',
  'std',
  'min',
  'max',
  'range',
  'slope',
  'deviation',
  'delta_lag1',
] as const;

export type FeatureName = (typeof FEATURE_COLUMNS)[number];
export type FeatureVector = Record<FeatureName, number>;

/** Statistiques brutes d'une fenêtre acceptée, avant baseline et décalage. */
export interface WindowStats {
  readonly windowStart: number;
  readonly windowEnd: number;
  readonly nPoints: number;
  readonly mean: number;
  readonly std: number;
  readonly min: number;
  readonly max: number;
  readonly range: number;
  readonly slope: number;
}

export interface Baseline {
  readonly mean: number;
  readonly std: number;
}

/**
 * Les quatre règles d'acceptation de `windows.py:_accepted`.
 *
 * TOUTES en `>` STRICT. Un trou de exactement 5,0 s est ACCEPTÉ. Écrire `>=`
 * inverse trois des quatre règles d'un coup, et aucun test de bout en bout ne
 * le remarque — seuls les cas limites de la fixture le voient.
 */
export function isAccepted(ts: readonly number[], windowStart: number): boolean {
  if (ts.length < MIN_POINTS) return false;

  for (let i = 1; i < ts.length; i += 1) {
    if (ts[i] - ts[i - 1] > MAX_GAP_SECONDS) return false;
  }
  if (ts[0] - windowStart > MAX_GAP_SECONDS) return false;
  if (windowStart + WINDOW_SECONDS - ts[ts.length - 1] > MAX_GAP_SECONDS) return false;

  return true;
}

/**
 * Les six statistiques brutes. `windows.py:_statistics`.
 */
export function windowStatistics(
  ts: readonly number[],
  values: readonly number[],
  windowStart: number,
): WindowStats {
  const n = values.length;

  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (let i = 0; i < n; i += 1) {
    const v = values[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = sum / n;

  // ÉCART-TYPE EN DEUX PASSES, ddof = 1 — `chunk_values.std(ddof=1)`.
  //
  // Surtout pas la forme « E[x²] − E[x]² » : algébriquement identique,
  // numériquement non. Sur 30 valeurs autour de 3,2 A elle perd assez de
  // chiffres significatifs pour échouer une assertion à 1e-12, et le bug
  // ressemblerait alors à une erreur du modèle plutôt qu'à une erreur d'ici.
  let sumSquaredDeviations = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - mean;
    sumSquaredDeviations += d * d;
  }
  const std = n > 1 ? Math.sqrt(sumSquaredDeviations / (n - 1)) : 0;

  // PENTE SUR LE TEMPS RÉEL, pas sur l'indice de ligne.
  //
  // `np.polyfit(elapsed, values, 1)[0]` où `elapsed = ts - ts[0]`. On écrit la
  // forme fermée Σ(t−t̄)(v−v̄) / Σ(t−t̄)² : algébriquement identique au moindres
  // carrés de numpy, qui passe lui par un `lstsq` sur une Vandermonde mise à
  // l'échelle. Identique n'est pas « bit à bit », d'où la tolérance dédiée de
  // 1e-9 sur cette seule feature dans la spec — mesurée à 1,388e-16 entre deux
  // versions de NumPy, pas supposée.
  //
  // Origine à `ts[0]` et non à `windowStart` : cela ne décale que l'ordonnée à
  // l'origine, la pente est inchangée — mais on réplique pour que le code se
  // lise comme la traduction qu'il est.
  const t0 = ts[0];
  let meanElapsed = 0;
  for (let i = 0; i < n; i += 1) meanElapsed += ts[i] - t0;
  meanElapsed /= n;

  let covariance = 0;
  let varianceT = 0;
  for (let i = 0; i < n; i += 1) {
    const dt = ts[i] - t0 - meanElapsed;
    covariance += dt * (values[i] - mean);
    varianceT += dt * dt;
  }
  const slope = varianceT === 0 ? 0 : covariance / varianceT;

  return {
    windowStart,
    windowEnd: windowStart + WINDOW_SECONDS,
    nPoints: n,
    mean,
    std,
    min,
    max,
    range: max - min,
    slope,
  };
}

/**
 * Les huit features, ou `null` si la fenêtre ne doit PAS être scorée.
 *
 * `null` n'est pas un échec : c'est le refus explicite que
 * `features.py:add_features` exprime en laissant tomber la ligne. Une fenêtre
 * qu'on ne peut pas décrire ne doit pas être décrite approximativement.
 *
 * @param previousAcceptedMean moyenne de la fenêtre ACCEPTÉE précédente.
 *        `null` pour la première de la série. Une fenêtre REJETÉE ne doit pas
 *        faire avancer ce décalage : `add_features` calcule `.diff()` sur la
 *        trame des fenêtres acceptées, les rejetées n'y figurent pas.
 */
export function buildFeatureVector(
  stats: WindowStats,
  baseline: Baseline | null,
  previousAcceptedMean: number | null,
): FeatureVector | null {
  // PAS DE BASELINE ⇒ PAS DE SCORE. Jamais de repli sur celle d'une autre
  // machine : `deviation` corrèle à 1,000000000000 avec `mean`, c'est une
  // translation pure, et une baseline empruntée décale chaque fenêtre. Mesuré :
  // un écart de charge de +15 % fait passer le taux de fausses alarmes de
  // 0,97 % à 2,60 %.
  if (baseline === null) return null;
  // `features.py:add_features` remplace un écart-type nul par NaN puis laisse
  // tomber la ligne : un z-score exige une référence qui a de la dispersion.
  if (baseline.std === 0 || !Number.isFinite(baseline.std)) return null;
  if (previousAcceptedMean === null) return null;

  const vector: FeatureVector = {
    mean: stats.mean,
    std: stats.std,
    min: stats.min,
    max: stats.max,
    range: stats.range,
    slope: stats.slope,
    deviation: (stats.mean - baseline.mean) / baseline.std,
    delta_lag1: stats.mean - previousAcceptedMean,
  };

  // Garde finale, miroir de `feature_matrix` : tout non fini et la fenêtre
  // n'est pas envoyée. Le sidecar la refuserait de toute façon (422), mais
  // échouer ici évite un aller-retour réseau et un log inutile.
  for (const name of FEATURE_COLUMNS) {
    if (!Number.isFinite(vector[name])) return null;
  }
  return vector;
}
