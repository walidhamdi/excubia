/** Fenetre d'analyse, en ms epoch. */
export interface DowntimeWindow {
  readonly from: number;
  readonly to: number;
}

export interface CategoryTotal {
  readonly category: string;
  readonly sec: number;
  readonly spans: number;
}

export interface ReasonTotal {
  readonly reasonSource: string | null;
  readonly reasonCode: string | null;
  readonly sec: number;
  readonly spans: number;
}

/**
 * Temps d'arret mesure par le serveur sur les periodes d'etat.
 *
 * Les DEUX disponibilites sont conservees : l'une rapporte la marche au temps
 * mesure, l'autre a la fenetre entiere. L'ecart est le temps que personne n'a
 * observe ; n'en garder qu'une, ce serait choisir a la place du lecteur.
 */
export interface DowntimeSummary {
  readonly periodSec: number;
  readonly observedSec: number;
  readonly unobservedSec: number;
  /** Observe hors perte de telemetrie : le temps ou l'on savait ce que faisait la machine. */
  readonly measuredSec: number;
  readonly runningSec: number;
  /** Mesure moins marche. */
  readonly stoppedSec: number;
  readonly byCategory: readonly CategoryTotal[];
  readonly byReason: readonly ReasonTotal[];
  readonly availabilityObserved: number | null;
  readonly availabilityWallClock: number | null;
}

export interface StateSpan {
  readonly id: string;
  readonly category: string;
  /** ms epoch. */
  readonly startedAt: number;
  /** ms epoch, null = en cours. */
  readonly endedAt: number | null;
  readonly reasonSource: string | null;
  readonly reasonCode: string | null;
  /** Fermee par la reprise au demarrage : sa duree est une BORNE, pas une mesure. */
  readonly closedByRecovery: boolean;
}

/** Periode ouverte d'une machine, avec l'instant de reception pour la faire avancer localement. */
export interface CurrentState {
  readonly category: string | null;
  /** Compte du SERVEUR a la reponse (s), null sans periode ouverte. */
  readonly sinceSec: number | null;
  /** ms epoch local, instant de la reponse. */
  readonly receivedAt: number;
}

/** Segment de la barre de repartition. `key` vaut une categorie, ou `UNOBSERVED`. */
export interface BreakdownSegment {
  readonly key: string;
  readonly sec: number;
  /** Part de la fenetre, 0-100. */
  readonly pct: number;
  readonly spans: number | null;
}

/** Periode placee sur la bande de temps, en pourcentage de la fenetre. */
export interface TimelineSegment {
  readonly id: string;
  readonly category: string;
  readonly leftPct: number;
  readonly widthPct: number;
  readonly durationSec: number;
  readonly closedByRecovery: boolean;
}

export const UNOBSERVED = 'UNOBSERVED';

/** Ordre d'empilement : la marche d'abord, la perte de telemetrie en dernier. */
export const CATEGORY_ORDER: readonly string[] = [
  'RUNNING',
  'IDLE',
  'ERROR',
  'PLANNED_STOP',
  'SLEEP',
  'TELEMETRY_LOSS',
];

/** `StopReasonSource` */
export const REASON_SOURCE_LABELS: Readonly<Record<string, string>> = {
  PLANNED_STOP: 'Arrêt planifié',
  SLEEP: 'Veille',
  TECHNICIAN: 'Technicien',
  INHERITED: 'Hérité',
  UNRESOLVED: 'Non élucidé',
};
