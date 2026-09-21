/**
 * HARNAIS DE REJEU — la machine tenue à l'écart, en entier.
 *
 * Les vecteurs d'or prouvent l'unité : un calcul, une fenêtre. Ils ne prouvent
 * PAS le CALENDRIER D'ÉMISSION, et c'est là qu'un tampon glissant se trompe
 * vraiment. Un tampon qui émettrait toutes les 12 s au lieu de 10, ou qui
 * perdrait la dernière fenêtre de chaque série, passe l'intégralité de
 * `window-features.spec.ts` sans broncher.
 *
 * Ici, les 63 473 relevés bruts de MA-SK-02 — la machine que le modèle n'a
 * jamais vue — traversent le tampon un par un, exactement comme le ferait le
 * flux MQTT. On compare ensuite le NOMBRE de fenêtres, la SÉQUENCE des débuts,
 * et deux sommes de contrôle sur les valeurs.
 *
 * Régénérer la fixture :
 *   cd apps/excubia-ml
 *   PYTHONPATH=../../ml-research/src python tools/emit_replay_fixture.py
 */

import replay from './replay-ma-sk-02.json';
import { CurrentWindowBuffer } from './current-window-buffer';
import { WindowStats, buildFeatureVector } from './window-features';

describe('rejeu complet de MA-SK-02', () => {
  const run = () => {
    const buffer = new CurrentWindowBuffer();
    const windows: WindowStats[] = [];
    for (let i = 0; i < replay.ts.length; i += 1) {
      windows.push(
        ...buffer.push(replay.machine, {
          ts: replay.ts[i],
          value: replay.values[i],
        }),
      );
    }
    windows.push(...buffer.flush(replay.machine));
    return { windows, buffer };
  };

  let result: ReturnType<typeof run>;
  beforeAll(() => {
    result = run();
  });

  it('produit exactement le même nombre de fenêtres que le lot Python', () => {
    expect(result.windows.length).toBe(replay.expected_window_count);
  });

  it('produit la même SÉQUENCE de débuts de fenêtre', () => {
    const starts = result.windows.map((w) => w.windowStart);
    expect(starts.slice(0, 5)).toEqual(replay.window_starts_head);
    expect(starts.slice(-5)).toEqual(replay.window_starts_tail);

    // Le pas est constant et vaut 10 s, sans exception : c'est précisément
    // l'invariant qu'aucun test unitaire ne peut voir.
    for (let i = 1; i < starts.length; i += 1) {
      const step = starts[i] - starts[i - 1];
      if (Math.abs(step - 10) > 1e-9) {
        throw new Error(`pas de ${step} s entre les fenêtres ${i - 1} et ${i}`);
      }
    }
  });

  it('calcule les mêmes valeurs, à la somme près', () => {
    let meanSum = 0;
    let slopeSum = 0;
    for (const w of result.windows) {
      meanSum += w.mean;
      slopeSum += w.slope;
    }
    // Somme sur ~13 000 termes : l'erreur relative admissible est plus large
    // que le 1e-12 d'une valeur isolée, parce que les arrondis s'accumulent et
    // que l'ordre de sommation diffère entre pandas et cette boucle.
    expect(Math.abs(meanSum - replay.checksum_mean_sum)).toBeLessThan(1e-6);
    expect(Math.abs(slopeSum - replay.checksum_slope_sum)).toBeLessThan(1e-9);
  });

  it('laisse exactement une fenêtre non scorable — la première de la série', () => {
    let scored = 0;
    let previousMean: number | null = null;
    for (const w of result.windows) {
      if (buildFeatureVector(w, replay.baseline, previousMean) !== null) scored += 1;
      previousMean = w.mean;
    }
    expect(scored).toBe(replay.expected_scored_count);
    expect(result.windows.length - scored).toBe(1);
  });

  it('n’écarte aucun relevé : la série de référence est propre et ordonnée', () => {
    expect(result.buffer.counters.droppedNonFinite).toBe(0);
    expect(result.buffer.counters.droppedOutOfOrder).toBe(0);
  });

  it('ne garde en mémoire qu’une seule série', () => {
    expect(result.buffer.trackedMachines).toBe(1);
  });
});
