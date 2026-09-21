import { Injectable } from '@nestjs/common';
import type { MachineStateCategory, MachineStatus } from '@prisma/client';

/**
 * Décide dans quel état se trouve une machine, et quand cet état change.
 *
 * ═══ POURQUOI CE REGISTRE N'OBSERVE PAS `Machine.status` ═══
 *
 * C'est la décision centrale, et elle est imposée par la mesure.
 *
 * `CURRENT` et `TOWER` écrivent tous deux `Machine.status` toutes les 2 s. Un
 * seul relevé en surintensité fait donc basculer la colonne à `ERROR`, puis la
 * trame `GREEN` de la tour la ramène à `RUNNING` deux secondes plus tard.
 * Rejoué sur le flux réel de MA-SK-02, cela donne **155 périodes `ERROR`
 * durant TOUTES moins de 2 s**.
 *
 * Le réflexe — filtrer les périodes trop courtes — détruit la donnée : les
 * mêmes relevés vus par `FaultEpisodeRegistry` donnent **7 épisodes de 48 à
 * 54 s**, qui sont les vraies pannes. Un seuil de 30 s posé sur le premier flux
 * n'en garderait AUCUNE et rapporterait zéro temps d'arrêt en panne.
 *
 * Le clignotement n'est pas du bruit à filtrer : c'est une COURSE entre deux
 * capteurs qui écrivent un seul champ. On ne débruite pas une course, on cesse
 * de l'observer. Ce registre garde donc la dernière contribution de chaque
 * SOURCE NOMMÉE et les réduit par précédence fixe.
 *
 * Classe PURE : aucune base, aucune injection, le temps est un paramètre.
 * C'est ce qui la rend testable, et c'est là que vit tout le risque.
 */

/** Qui parle. Chaque source garde sa propre contribution. */
export type StateSource = 'SENSOR' | 'LIVENESS' | 'SLEEP' | 'PLANNED' | 'FAULT';

export interface Observation {
  /** Statut déduit des seuils capteur. `SENSOR` uniquement. */
  readonly status?: MachineStatus;
  /** Condition active ? `LIVENESS` (boîtier muet), `SLEEP`, `PLANNED`, `FAULT`. */
  readonly active?: boolean;
}

export interface ResolvedState {
  readonly category: MachineStateCategory;
  readonly rawStatus: MachineStatus;
  /** Début RÉEL, antidaté à la première contribution ayant amorcé le changement. */
  readonly startedAt: number;
}

export type StateTransition =
  | { readonly kind: 'unchanged' }
  | {
      readonly kind: 'changed';
      /** `null` = première période connue pour cette machine. */
      readonly closed: ResolvedState | null;
      readonly opened: ResolvedState;
    };

interface Contributions {
  sensor: MachineStatus | null;
  telemetryLost: boolean;
  sleeping: boolean;
  planned: boolean;
  faulted: boolean;
}

interface Series {
  contributions: Contributions;
  current: ResolvedState | null;
  /** Changement en attente de confirmation. Voir l'hystérésis ci-dessous. */
  pending: { category: MachineStateCategory; rawStatus: MachineStatus; since: number } | null;
}

/**
 * L'axe DISPONIBILITÉ : les deux seules catégories qui peuvent osciller sans
 * que rien de réel ne change.
 *
 * Les autres sont des DÉCLARATIONS — un arrêt planifié, un sommeil, un boîtier
 * muet — vraies à l'instant où elles sont faites. Les retarder décalerait une
 * frontière que quelqu'un a posée explicitement.
 */
const AVAILABILITY_CATEGORIES: ReadonlySet<MachineStateCategory> = new Set([
  'RUNNING',
  'IDLE',
] as MachineStateCategory[]);

/**
 * Les déclarations, qui l'emportent sur tout et n'attendent jamais.
 *
 * Testées AVANT la sortie d'`ERROR` : un boîtier qui meurt pendant une panne
 * doit passer `TELEMETRY_LOSS` immédiatement, et non trente secondes plus tard.
 */
const DECLARED_CATEGORIES: ReadonlySet<MachineStateCategory> = new Set([
  'TELEMETRY_LOSS',
  'PLANNED_STOP',
  'SLEEP',
] as MachineStateCategory[]);

@Injectable()
export class MachineStateRegistry {
  /**
   * Durée minimale par défaut avant qu'un basculement RUNNING↔IDLE soit retenu.
   *
   * ═══ POURQUOI CE NOMBRE PEUT DÉSORMAIS DIFFÉRER DE `REARM_COOLDOWN_MS` ═══
   *
   * La version précédente imposait un nombre unique, au motif qu'un second
   * pourrait diverger du premier. Le motif était bon ; la conclusion était trop
   * large. Les deux nombres ne répondent pas à la même question :
   *
   *   `REARM_COOLDOWN_MS` — « est-ce le MÊME épisode de panne ? »
   *                         Porte sur l'identité d'un défaut métier, et reste
   *                         seule maîtresse de l'axe PANNE. Inchangée.
   *   `MIN_DWELL_MS`      — « le RÉGIME de la machine a-t-il changé ? »
   *                         Porte sur la disponibilité, et dépend de la cadence
   *                         de publication : trente secondes, c'est une trame
   *                         pour un boîtier à 30 s, et quinze pour un à 2 s.
   *
   * Un seul nombre pour les deux revenait à dire qu'un boîtier rapide doit être
   * aussi lent à confirmer qu'un boîtier lent. L'appelant fournit donc la durée
   * réelle (voir `LivenessRegistry.availabilityDwellFor`) ; cette constante
   * reste le repli quand la cadence est inconnue, et vaut l'ancien
   * comportement.
   *
   * RAPPEL — l'hystérésis n'a JAMAIS retardé l'histoire, seulement sa
   * confirmation : la période est antidatée à `pending.since`. Raccourcir ce
   * délai rend l'affichage plus vif ; cela ne rend pas l'archive plus juste,
   * elle l'était déjà.
   */
  static readonly MIN_DWELL_MS = 30_000;

  /**
   * Délai de confirmation à la SORTIE d'`ERROR`, antidaté à l'instant réel du
   * retour à la normale.
   *
   * `anyFaulted` retombe à `false` dès le premier relevé sain. Fermer la
   * période là produit une période `ERROR` de 0 s dès que la métrique oscille
   * autour de son seuil — exactement ce qu'on mesure en base. On attend donc la
   * fenêtre de réarmement avant de conclure, et si la panne repart dans
   * l'intervalle la période reste UNE SEULE période continue.
   *
   * Même valeur que `FaultEpisodeRegistry.REARM_COOLDOWN_MS`, et ici c'est bien
   * la même question : l'axe panne garde son nombre.
   */
  static readonly FAULT_EXIT_DWELL_MS = 30_000;

  private readonly series = new Map<string, Series>();

  /**
   * Enregistre une contribution et dit ce qu'elle change.
   *
   * À appeler à CHAQUE relevé, changement ou non — comme `observe` du registre
   * d'épisodes. C'est le passage du temps qui confirme un changement en
   * attente, donc une source silencieuse laisserait l'hystérésis suspendue.
   */
  observe(
    machineId: string,
    source: StateSource,
    observation: Observation,
    now: number = Date.now(),
    dwellMs: number = MachineStateRegistry.MIN_DWELL_MS,
  ): StateTransition {
    const series = this.seriesFor(machineId);
    this.apply(series.contributions, source, observation);
    return this.settle(series, now, dwellMs);
  }

  /**
   * Applique PLUSIEURS contributions puis résout UNE seule fois.
   *
   * Une trame capteur porte trois informations d'un coup : le statut mesuré,
   * l'état du calendrier, et l'existence d'un épisode de panne. Les poser
   * séparément ferait résoudre trois fois et pourrait ouvrir puis refermer une
   * période intermédiaire qui n'a jamais existé — par exemple `IDLE` pendant le
   * temps qui sépare la pose du statut de celle du drapeau de panne.
   */
  observeAll(
    machineId: string,
    patches: ReadonlyArray<readonly [StateSource, Observation]>,
    now: number = Date.now(),
    dwellMs: number = MachineStateRegistry.MIN_DWELL_MS,
  ): StateTransition {
    const series = this.seriesFor(machineId);
    for (const [source, observation] of patches) {
      this.apply(series.contributions, source, observation);
    }
    return this.settle(series, now, dwellMs);
  }

  /**
   * Fait avancer le temps sans nouvelle contribution.
   *
   * Nécessaire : un basculement en attente doit se confirmer même si plus rien
   * n'arrive. Sans cela, une machine qui s'arrête net — donc qui cesse
   * d'émettre — resterait éternellement « en attente de confirmation »
   * d'un IDLE que personne ne viendrait plus valider.
   */
  tick(
    machineId: string,
    now: number = Date.now(),
    dwellMs: number = MachineStateRegistry.MIN_DWELL_MS,
  ): StateTransition {
    const series = this.series.get(machineId);
    if (series === undefined) return { kind: 'unchanged' };
    return this.settle(series, now, dwellMs);
  }

  /** L'état courant, ou `null` si aucune période n'est ouverte. */
  current(machineId: string): ResolvedState | null {
    return this.series.get(machineId)?.current ?? null;
  }

  /**
   * Réamorce depuis la base après un redémarrage.
   *
   * On ne restaure QUE la période ouverte, jamais les contributions : elles
   * sont perdues et doivent être réapprises des trames. Sans cela, la première
   * trame après un redémarrage refermerait la période reprise et en ouvrirait
   * une identique, découpant une seule vraie période en deux.
   */
  restore(machineId: string, state: ResolvedState): void {
    this.seriesFor(machineId).current = state;
  }

  forget(machineId: string): void {
    this.series.delete(machineId);
  }

  get trackedMachines(): number {
    return this.series.size;
  }

  // ---- interne ---------------------------------------------------------

  private seriesFor(machineId: string): Series {
    let series = this.series.get(machineId);
    if (series === undefined) {
      series = {
        contributions: {
          sensor: null,
          telemetryLost: false,
          sleeping: false,
          planned: false,
          faulted: false,
        },
        current: null,
        pending: null,
      };
      this.series.set(machineId, series);
    }
    return series;
  }

  private apply(c: Contributions, source: StateSource, o: Observation): void {
    switch (source) {
      case 'SENSOR':
        if (o.status !== undefined) c.sensor = o.status;
        // Une trame reçue prouve que le boîtier parle. Sans cette ligne, la
        // perte de télémétrie ne se refermerait jamais : `LivenessRegistry`
        // détecte le front descendant mais n'émet AUCUN événement de retour.
        c.telemetryLost = false;
        break;
      case 'LIVENESS':
        c.telemetryLost = o.active === true;
        break;
      case 'SLEEP':
        c.sleeping = o.active === true;
        break;
      case 'PLANNED':
        c.planned = o.active === true;
        break;
      case 'FAULT':
        c.faulted = o.active === true;
        break;
    }
  }

  /**
   * La précédence. L'ordre est le raisonnement.
   */
  private resolve(c: Contributions): { category: MachineStateCategory; rawStatus: MachineStatus } {
    // 1. Boîtier muet : plus rien n'est CONNAISSABLE. Ni arrêt, ni marche —
    //    et surtout pas « arrêtée », qui serait une affirmation qu'on n'a pas.
    if (c.telemetryLost) return { category: 'TELEMETRY_LOSS', rawStatus: 'OFF' };

    // 2. et 3. Des DÉCLARATIONS humaines. Elles priment sur ce que mesurent les
    //    capteurs parce qu'elles portent un motif, et qu'un arrêt expliqué
    //    n'a pas à être requalifié par un seuil.
    if (c.planned) return { category: 'PLANNED_STOP', rawStatus: 'PLANNED_STOP' };
    if (c.sleeping) return { category: 'SLEEP', rawStatus: 'MAINTENANCE' };

    // 4. La panne. `ERROR` est DÉFINI comme « au moins une métrique a un
    //    épisode ouvert » — il hérite donc de l'anti-rebond de 30 s du registre
    //    d'épisodes, et la ligne de temps ne peut pas contredire les ordres de
    //    réparation, les deux sortant de la même source.
    if (c.faulted) return { category: 'ERROR', rawStatus: 'ERROR' };

    // 5. et 6. L'axe disponibilité. Tout ce qui n'est pas explicitement en
    //    marche est du temps où la machine ne produit pas.
    if (c.sensor === 'RUNNING') return { category: 'RUNNING', rawStatus: 'RUNNING' };
    return { category: 'IDLE', rawStatus: c.sensor ?? 'OFF' };
  }

  /**
   * Combien de temps ce basculement PRÉCIS doit être confirmé, en ms.
   *
   * `0` = immédiat. L'hystérésis est ASYMÉTRIQUE parce que les transitions ne
   * se valent pas : entrer en panne doit être vu tout de suite, en sortir
   * demande une preuve.
   */
  private dwellFor(
    from: MachineStateCategory | null,
    to: MachineStateCategory,
    dwellMs: number,
  ): number {
    // Première période connue : rien à débattre. Faire attendre ferait démarrer
    // chaque machine par un trou que rien ne décrirait.
    if (from === null) return 0;

    // Une déclaration est vraie à l'instant où elle est faite. Testé AVANT la
    // sortie de panne : un boîtier qui meurt pendant une panne est muet tout de
    // suite, il n'attend pas la fenêtre de réarmement.
    if (DECLARED_CATEGORIES.has(to)) return 0;

    // ENTRÉE en panne : immédiate, à la trame près.
    if (to === 'ERROR') return 0;

    // SORTIE de panne : confirmée, puis antidatée au retour réel à la normale.
    if (from === 'ERROR') return MachineStateRegistry.FAULT_EXIT_DWELL_MS;

    // Axe disponibilité : le seul qui oscille sans que rien de réel ne change.
    if (AVAILABILITY_CATEGORIES.has(from) && AVAILABILITY_CATEGORIES.has(to)) {
      return dwellMs;
    }

    // Sortie d'une déclaration vers un état mesuré : immédiat. Retarder la FIN
    // d'un arrêt gonflerait le temps d'arrêt autant que retarder son début le
    // réduirait.
    return 0;
  }

  private settle(series: Series, now: number, dwellMs: number): StateTransition {
    const next = this.resolve(series.contributions);

    if (series.current !== null && series.current.category === next.category) {
      // Revenu à l'état courant : le basculement en attente est annulé. C'est
      // l'hystérésis qui fait son travail — et c'est ce qui garde UNE SEULE
      // période `ERROR` quand une métrique oscille autour de son seuil.
      series.pending = null;
      return { kind: 'unchanged' };
    }

    const required = this.dwellFor(series.current?.category ?? null, next.category, dwellMs);
    const immediate = required === 0;

    if (!immediate) {
      if (series.pending === null || series.pending.category !== next.category) {
        series.pending = { ...next, since: now };
        return { kind: 'unchanged' };
      }
      if (now - series.pending.since < required) {
        return { kind: 'unchanged' };
      }
    }

    // ANTIDATAGE. La période commence quand la contribution a changé, pas
    // quand on a fini d'en être sûr. Sans cela chaque frontière glisserait de
    // 30 s : chaque arrêt paraîtrait 30 s plus court et chaque marche 30 s plus
    // longue, systématiquement et dans le même sens.
    const startedAt = immediate ? now : (series.pending?.since ?? now);
    const opened: ResolvedState = { ...next, startedAt };
    const closed = series.current;

    series.current = opened;
    series.pending = null;
    return { kind: 'changed', closed, opened };
  }
}
