import type { SensorEvent } from '@domain/events/event.model';
import type { LearningMode } from './machine.model';

/**
 * Sante du boitier vue depuis la machine.
 *
 * Trois cas et non un objet a champs facultatifs : « aucun boitier » et
 * « boitier muet » ne se lisent pas pareil, et un « 0 % CPU » invente les
 * confondrait avec une mesure.
 */
export type JetsonHealth =
  | { readonly kind: 'no-jetson' }
  | { readonly kind: 'no-heartbeat' }
  | {
      readonly kind: 'reported';
      readonly online: boolean;
      /** ISO. */
      readonly lastSeenAt: string;
      readonly uptimeSec: number;
      readonly cpuTempC: number | null;
      readonly cpuPercent: number | null;
      readonly memoryPercent: number | null;
      readonly cameras: number;
      readonly ocrActive: boolean;
    };

export interface TimelinePage {
  readonly items: readonly SensorEvent[];
  readonly total: number;
  readonly skip: number;
  readonly take: number;
}

/** Une panne passee : ordre de reparation, vu depuis la machine. */
export interface FaultRecord {
  readonly id: string;
  readonly errorCode: string | null;
  readonly description: string | null;
  readonly priority: string;
  readonly status: string;
  readonly metric: string | null;
  /** ISO. */
  readonly openedAt: string;
  readonly minutesToResolve: number | null;
  readonly resolvedBy: string | null;
  readonly report: string | null;
  readonly actionTaken: string | null;
  readonly partsUsed: readonly string[];
  readonly photos: readonly string[];
  readonly audio: string | null;
  /** Vrai s'il y a quelque chose a deplier (rapport, geste, pieces, enregistrements). */
  readonly hasDetails: boolean;
}

export const PLANNED_STOP_TYPES = [
  'SHIFT_CHANGE',
  'BREAK',
  'PREVENTIVE',
  'PRODUCTION_CHANGE',
  'CALIBRATION',
  'WEEKEND',
  'CUSTOM',
] as const;

export type PlannedStopType = (typeof PLANNED_STOP_TYPES)[number];

export const PLANNED_STOP_LABELS: Readonly<Record<string, string>> = {
  SHIFT_CHANGE: "Changement d'équipe",
  BREAK: 'Pause',
  PREVENTIVE: 'Maintenance préventive',
  PRODUCTION_CHANGE: 'Changement de production',
  CALIBRATION: 'Étalonnage',
  WEEKEND: 'Week-end',
  CUSTOM: 'Autre',
};

export interface PlannedStop {
  readonly id: string;
  readonly type: string;
  readonly description: string | null;
  /** ISO. */
  readonly startAt: string;
  readonly endAt: string;
}

export interface CreatePlannedStopCommand {
  readonly machineId: string;
  readonly type: PlannedStopType;
  readonly description: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

export interface AvailableJetson {
  readonly id: string;
  readonly label: string;
  readonly matricule: string;
  readonly online: boolean;
}

/** Ordre de reparation, reduit a ce qu'en affiche la fiche machine. */
export interface MachineRepairOrder {
  readonly id: string;
  readonly status: string;
  readonly priority: string;
  readonly description: string | null;
  readonly errorCode: string | null;
  /** ISO. */
  readonly createdAt: string;
}

export interface LearningStatus {
  readonly mode: LearningMode;
  readonly progress: number;
  readonly daysRemaining: number;
  readonly durationDays: number | null;
  readonly eventsObserved: number;
  readonly cyclesObserved: number;
  readonly startedAt: string | null;
  readonly ready: boolean;
}

export interface JetsonCamera {
  readonly id: string;
  readonly label: string;
  readonly role: string;
  /** `detected`, `simulated`, `offline`… */
  readonly status: string;
  /** URL du flux MJPEG, null si la camera est hors ligne. */
  readonly streamUrl: string | null;
}
