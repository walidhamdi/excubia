/**
 * Le tampon glissant : des relevés MQTT entrent, des fenêtres de 60 s sortent.
 *
 * EN MÉMOIRE, ET C'EST CONTRAINT, pas choisi. Le modèle Prisma `Event` n'a
 * AUCUN index — pas même sur `(machineId, createdAt)` — et l'horodatage
 * appareil vit à l'intérieur du blob `data` en Json non typé. Reconstituer une
 * fenêtre par requête serait un balayage séquentiel de 500 000 lignes plus une
 * extraction JSON par ligne, et trierait par `createdAt` (heure d'ingestion)
 * au lieu de l'heure d'émission — produisant d'AUTRES features à partir des
 * mêmes données.
 *
 * Traduction de `excubia_ml/windows.py:window_stats`, avec une différence
 * assumée et une addition, toutes deux documentées plus bas.
 */

import {
  MAX_GAP_SECONDS,
  MIN_POINTS,
  STEP_SECONDS,
  WINDOW_SECONDS,
  WindowStats,
  isAccepted,
  windowStatistics,
} from './window-features';

export interface Sample {
  /** Horodatage APPAREIL, epoch en secondes flottantes. Jamais `createdAt`. */
  readonly ts: number;
  readonly value: number;
}

export interface BufferCounters {
  /** Relevés écartés parce que `ts` ou `value` n'était pas fini. */
  droppedNonFinite: number;
  /** Relevés arrivés dans le désordre — voir la note ci-dessous. */
  droppedOutOfOrder: number;
  /** Fenêtres évaluées puis refusées par les règles d'acceptation. */
  rejectedWindows: number;
  /** Fenêtres émises. */
  emittedWindows: number;
}

interface Series {
  ts: number[];
  values: number[];
  /** Ancre : le PREMIER horodatage vu pour cette machine. */
  anchor: number;
  /** Index de la prochaine fenêtre à évaluer. */
  index: number;
  lastTs: number;
}

/**
 * Le tampon, une série par machine.
 *
 * Volontairement sans dépendance Nest : c'est une classe pure, testable sans
 * conteneur d'injection, et c'est là que vit tout le risque de parité.
 */
export class CurrentWindowBuffer {
  private readonly series = new Map<string, Series>();

  readonly counters: BufferCounters = {
    droppedNonFinite: 0,
    droppedOutOfOrder: 0,
    rejectedWindows: 0,
    emittedWindows: 0,
  };

  /**
   * Ajoute un relevé et rend les fenêtres devenues complètes.
   *
   * Rend un tableau, souvent vide : à une cadence de 2 s et un pas de 10 s,
   * une fenêtre sort environ un relevé sur cinq.
   */
  push(machineId: string, sample: Sample): WindowStats[] {
    // TROU NON COMBLÉ, JAMAIS. Un relevé manquant ou non fini est écarté et
    // compté ; on ne substitue pas `Date.now()` ni une interpolation. Combler
    // un trou de télémétrie donnerait au modèle une tendance lisse qui n'a
    // jamais eu lieu — c'est précisément ce que `windows.py` refuse en tête de
    // module.
    if (!Number.isFinite(sample.ts) || !Number.isFinite(sample.value)) {
      this.counters.droppedNonFinite += 1;
      return [];
    }

    let s = this.series.get(machineId);
    if (s === undefined) {
      s = {
        ts: [],
        values: [],
        anchor: sample.ts,
        index: 0,
        lastTs: Number.NEGATIVE_INFINITY,
      };
      this.series.set(machineId, s);
    }

    // DIVERGENCE ASSUMÉE AVEC PYTHON, et elle est volontairement plus stricte.
    //
    // `window_stats` ne trie jamais : il appelle `searchsorted` sur les
    // horodatages tels qu'ils arrivent. Sur une trame désordonnée, il découpe
    // donc de travers EN SILENCE plutôt que de lever. MQTT peut livrer dans le
    // désordre. Ici on écarte le relevé et on le compte.
    //
    // Conséquence à connaître : un flux désordonné ne peut pas servir de
    // fixture de parité, puisque les deux implémentations en font des choses
    // différentes. Aucun cas de la fixture n'en contient.
    if (sample.ts <= s.lastTs) {
      this.counters.droppedOutOfOrder += 1;
      return [];
    }

    s.ts.push(sample.ts);
    s.values.push(sample.value);
    s.lastTs = sample.ts;

    // Une fenêtre n'est SÛREMENT complète qu'une fois `start + 60` dépassé :
    // tant que le flux n'a pas atteint cette borne, un relevé peut encore y
    // tomber. `window_stats` travaille en lot et connaît la fin de la série, il
    // peut donc émettre jusqu'à `lastTs + 5 − 60` ; ici, en flux, la queue
    // n'est émise que par `flush()`.
    const windows = this.drain(machineId, s, s.lastTs - WINDOW_SECONDS);
    this.evict(s);
    return windows;
  }

  /**
   * Émet les fenêtres de queue, avec la règle du traitement par lot.
   *
   * C'est ce qui réconcilie le flux et `window_stats` : après avoir rejoué une
   * série entière, `push()` puis `flush()` produisent exactement la même liste
   * que le lot Python. Sans cela, les dernières fenêtres — celles dont le bord
   * droit dépasse le dernier relevé de moins de 5 s — manqueraient, et le
   * harnais de rejeu échouerait sur un écart qui n'est pas un bug.
   *
   * En production ce n'est appelé que sur arrêt d'une machine.
   */
  flush(machineId: string): WindowStats[] {
    const s = this.series.get(machineId);
    if (s === undefined) return [];
    return this.drain(machineId, s, s.lastTs + MAX_GAP_SECONDS - WINDOW_SECONDS);
  }

  forget(machineId: string): void {
    this.series.delete(machineId);
  }

  /** Nombre de séries suivies — pour une sonde de santé, pas pour la logique. */
  get trackedMachines(): number {
    return this.series.size;
  }

  private drain(machineId: string, s: Series, lastStart: number): WindowStats[] {
    const out: WindowStats[] = [];

    // `window_stats` saute une série entière tant qu'elle a moins de MIN_POINTS
    // relevés, avant même de calculer une borne de fenêtre.
    if (s.ts.length < MIN_POINTS) return out;

    for (;;) {
      const start = s.anchor + s.index * STEP_SECONDS;
      if (start > lastStart) break;

      // INTERVALLE SEMI-OUVERT [start, start+60).
      // `searchsorted(..., side="left")` aux DEUX bornes : un relevé tombant
      // exactement sur `start + 60` appartient à la fenêtre SUIVANTE. Décalage
      // d'une unité invisible sans le cas de fixture qui le couvre.
      const lo = lowerBound(s.ts, start);
      const hi = lowerBound(s.ts, start + WINDOW_SECONDS);
      const ts = s.ts.slice(lo, hi);

      if (isAccepted(ts, start)) {
        out.push(windowStatistics(ts, s.values.slice(lo, hi), start));
        this.counters.emittedWindows += 1;
      } else {
        this.counters.rejectedWindows += 1;
      }
      s.index += 1;
    }
    return out;
  }

  /**
   * Purge par le TEMPS, jamais par le nombre.
   *
   * On garde `WINDOW + MAX_GAP` = 65 s. Une purge par compteur casserait la
   * règle des 25 points en silence le jour où la cadence change. À 2 s cela
   * fait ~33 relevés par machine — quelques centaines d'octets.
   */
  private evict(s: Series): void {
    const horizon = s.anchor + s.index * STEP_SECONDS;
    const cutoff = Math.min(horizon, s.lastTs - (WINDOW_SECONDS + MAX_GAP_SECONDS));
    if (cutoff <= s.ts[0]) return;

    const keepFrom = lowerBound(s.ts, cutoff);
    if (keepFrom <= 0) return;
    s.ts = s.ts.slice(keepFrom);
    s.values = s.values.slice(keepFrom);
  }
}

/**
 * Premier index dont la valeur est >= `target`. Équivalent de
 * `np.searchsorted(a, target, side="left")`.
 */
function lowerBound(sorted: readonly number[], target: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
