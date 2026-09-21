/**
 * PARITÉ AVEC PYTHON.
 *
 * `golden-vectors.json` est produit par
 * `apps/excubia-ml/tools/emit_golden_vectors.py`, qui appelle le VRAI
 * `excubia_ml.windows.window_stats`. Le même fichier, aux mêmes octets, est lu
 * ici et par `apps/excubia-ml/tests/test_golden_vectors.py`. Aucune valeur de
 * ce fichier n'a été tapée à la main : une fixture écrite à la main ne teste
 * que la personne qui l'a écrite.
 *
 * Régénérer :
 *   cd apps/excubia-ml
 *   PYTHONPATH=../../ml-research/src python tools/emit_golden_vectors.py
 */

import fixture from './golden-vectors.json';
import { CurrentWindowBuffer } from './current-window-buffer';
import {
  FEATURE_COLUMNS,
  MAX_GAP_SECONDS,
  MIN_POINTS,
  STEP_SECONDS,
  WINDOW_SECONDS,
  WindowStats,
  buildFeatureVector,
} from './window-features';

/**
 * `slope` a sa propre tolérance, et le chiffre est MESURÉ.
 *
 * Reconstruire le jeu v2 sous une autre version de NumPy a reproduit chaque
 * colonne au bit près SAUF `slope`, qui a bougé de 1,388e-16 — un ULP.
 * `np.polyfit` degré 1 passe par un `lstsq` sur une Vandermonde mise à
 * l'échelle ; la forme fermée utilisée ici est algébriquement identique et pas
 * bit à bit.
 *
 * NE PAS relâcher les autres à 1e-6 pour faire passer `slope` : cela cacherait
 * un vrai bug sur `mean` derrière une bizarrerie numérique connue.
 */
const SLOPE_ABS_TOL = 1e-9;
const STRICT_REL_TOL = 1e-12;

type Case = (typeof fixture)['cases'][number];

const expectClose = (name: string, got: number, want: number, where: string) => {
  const tolerance =
    name === 'slope'
      ? SLOPE_ABS_TOL
      : Math.max(Math.abs(want) * STRICT_REL_TOL, 1e-15);
  const delta = Math.abs(got - want);
  if (delta > tolerance) {
    throw new Error(
      `${where}.${name} : ${got} != ${want} (écart ${delta.toExponential(3)}, ` +
        `toléré ${tolerance.toExponential(3)})`,
    );
  }
};

/**
 * `null` dans la fixture = valeur non finie.
 *
 * Python `json.dump` écrit `NaN` nu, qui n'est pas du JSON valide et fait
 * échouer `JSON.parse` avant même le premier test. L'émetteur encode donc les
 * valeurs non finies en `null` ; on les relit ici en NaN, et les deux côtés les
 * écartent de la même façon.
 */
const toNumbers = (values: (number | null)[]): number[] =>
  values.map((v) => (v === null ? Number.NaN : v));

/** Rejoue une série brute exactement comme le ferait le flux MQTT. */
const replay = (ts: number[], values: number[]) => {
  const buffer = new CurrentWindowBuffer();
  const windows: WindowStats[] = [];
  for (let i = 0; i < ts.length; i += 1) {
    windows.push(...buffer.push('GOLDEN', { ts: ts[i], value: values[i] }));
  }
  // La queue : les fenêtres dont le bord droit dépasse le dernier relevé de
  // moins de 5 s. Le lot Python les émet parce qu'il connaît la fin de la
  // série ; en flux elles n'existent qu'à l'arrêt.
  windows.push(...buffer.flush('GOLDEN'));
  return { windows, buffer };
};

describe('constantes de fenêtrage', () => {
  it('reprend celles de windows.py, à la valeur près', () => {
    expect(WINDOW_SECONDS).toBe(fixture.generator.window_seconds);
    expect(STEP_SECONDS).toBe(fixture.generator.step_seconds);
    expect(MIN_POINTS).toBe(fixture.generator.min_points);
    expect(MAX_GAP_SECONDS).toBe(fixture.generator.max_gap_seconds);
  });

  it('expose les huit colonnes dans l’ordre du modèle', () => {
    expect([...FEATURE_COLUMNS]).toEqual([
      'mean',
      'std',
      'min',
      'max',
      'range',
      'slope',
      'deviation',
      'delta_lag1',
    ]);
  });
});

describe('parité fenêtre par fenêtre avec le pipeline Python', () => {
  for (const testCase of fixture.cases as Case[]) {
    it(`${testCase.id} — ${testCase.note}`, () => {
      const { windows } = replay(testCase.input.ts, toNumbers(testCase.input.values));
      const expected = testCase.accepted_windows;

      // Le CALENDRIER D'ÉMISSION d'abord. Un tampon qui émet toutes les 12 s au
      // lieu de 10 passe toutes les comparaisons de valeurs et reste faux.
      expect(windows.length).toBe(expected.length);
      expect(windows.map((w) => w.windowStart)).toEqual(
        expected.map((w) => w.window_start),
      );
      expect(windows.map((w) => w.nPoints)).toEqual(expected.map((w) => w.n_points));

      windows.forEach((got, i) => {
        const want = expected[i];
        expect(got.windowEnd).toBe(want.window_end);
        for (const [name, value] of Object.entries(want.stats)) {
          const mine = got[name as keyof typeof got] as number;
          expectClose(name, mine, value as number, `${testCase.id}[${i}]`);
        }
      });
    });
  }
});

describe('les huit features', () => {
  for (const testCase of fixture.cases as Case[]) {
    const scored = testCase.accepted_windows.filter((w) => w.features !== null);
    if (scored.length === 0) continue;

    it(`${testCase.id} — deviation et delta_lag1`, () => {
      const { windows } = replay(testCase.input.ts, toNumbers(testCase.input.values));
      let previousMean = testCase.input.previous_window_mean;

      windows.forEach((stats, i) => {
        const vector = buildFeatureVector(
          stats,
          testCase.input.baseline,
          previousMean,
        );
        previousMean = stats.mean;

        const want = testCase.accepted_windows[i].features;
        if (want === null) {
          expect(vector).toBeNull();
          return;
        }
        expect(vector).not.toBeNull();
        for (const name of FEATURE_COLUMNS) {
          expectClose(name, vector![name], want[name], `${testCase.id}[${i}]`);
        }
      });
    });
  }
});

describe('les règles d’acceptation, à leurs bornes exactes', () => {
  const caseById = (id: string) =>
    (fixture.cases as Case[]).find((c) => c.id === id)!;

  it.each([
    ['gap-exactly-5s-accepted', 1, 'un trou de EXACTEMENT 5,0 s passe — la règle est « > 5,0 »'],
    ['gap-5001ms-rejected', 0, '5,001 s ne passe pas'],
    ['24-points-rejected', 0, '24 points, un de moins que le minimum'],
    ['leading-edge-exactly-5s-accepted', 1, 'premier relevé à exactement 5,0 s du début'],
    ['leading-edge-5001ms-rejected', 0, 'premier relevé à 5,001 s du début'],
    ['trailing-edge-exactly-5s-accepted', 1, 'dernier relevé à exactement 5,0 s de la fin'],
  ])('%s → %i fenêtre(s) (%s)', (id, count) => {
    const testCase = caseById(id as string);
    const { windows } = replay(testCase.input.ts, toNumbers(testCase.input.values));
    expect(windows.length).toBe(count);
  });

  it('l’intervalle est semi-ouvert : un relevé à start+60 va dans la fenêtre SUIVANTE', () => {
    const testCase = caseById('sample-exactly-at-window-end-belongs-to-next');
    const { windows } = replay(testCase.input.ts, toNumbers(testCase.input.values));
    const first = windows[0];
    expect(first.windowStart).toBe(0);
    expect(first.windowEnd).toBe(60);
    expect(testCase.input.ts).toContain(60);
    expect(first.nPoints).toBe(
      testCase.input.ts.filter((t) => t >= 0 && t < 60).length,
    );
  });

  it('la première fenêtre d’une série n’est pas scorée', () => {
    const testCase = caseById('first-window-of-a-series');
    const { windows } = replay(testCase.input.ts, toNumbers(testCase.input.values));
    expect(buildFeatureVector(windows[0], testCase.input.baseline, null)).toBeNull();
  });
});

describe('refus explicites', () => {
  const anyStats = () => {
    const ts = Array.from({ length: 30 }, (_, i) => i * 2);
    const { windows } = replay(ts, ts.map(() => 3.2));
    return windows[0];
  };

  it('pas de baseline ⇒ pas de score, jamais un repli', () => {
    expect(buildFeatureVector(anyStats(), null, 3.2)).toBeNull();
  });

  it('une baseline sans dispersion ⇒ pas de score', () => {
    expect(buildFeatureVector(anyStats(), { mean: 3.2, std: 0 }, 3.2)).toBeNull();
  });

  it('un relevé non fini est écarté et compté, jamais comblé', () => {
    const buffer = new CurrentWindowBuffer();
    buffer.push('M', { ts: 0, value: Number.NaN });
    buffer.push('M', { ts: 2, value: Number.POSITIVE_INFINITY });
    buffer.push('M', { ts: Number.NaN, value: 3.2 });
    expect(buffer.counters.droppedNonFinite).toBe(3);
  });

  it('un relevé hors séquence est écarté — divergence assumée avec Python', () => {
    const buffer = new CurrentWindowBuffer();
    buffer.push('M', { ts: 10, value: 3.2 });
    buffer.push('M', { ts: 8, value: 3.2 });
    buffer.push('M', { ts: 10, value: 3.2 });
    expect(buffer.counters.droppedOutOfOrder).toBe(2);
  });
});
