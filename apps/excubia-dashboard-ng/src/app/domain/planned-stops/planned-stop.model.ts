/** Enum serveur `PlannedStopType` — le schema Joi refuse toute autre valeur. */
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

export const PLANNED_STOP_TYPE_LABELS: Readonly<Record<string, string>> = {
  SHIFT_CHANGE: "Changement d'équipe",
  BREAK: 'Pause',
  PREVENTIVE: 'Maintenance préventive',
  PRODUCTION_CHANGE: 'Changement de production',
  CALIBRATION: 'Calibration',
  WEEKEND: 'Week-end',
  CUSTOM: 'Autre',
};

/** Position de la fenetre par rapport a maintenant. */
export type PlannedStopPhase = 'ONGOING' | 'UPCOMING' | 'PAST';

export interface PlannedStop {
  readonly id: string;
  readonly machineId: string;
  readonly machineName: string;
  /** Null si la machine n'est pas embarquee dans la reponse. */
  readonly companyId: string | null;
  readonly type: string;
  readonly description: string | null;
  /** ISO. */
  readonly startAt: string;
  /** ISO. */
  readonly endAt: string;
}

export interface CreatePlannedStopCommand {
  readonly machineId: string;
  readonly type: PlannedStopType;
  readonly description: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

export const plannedStopPhase = (stop: PlannedStop, now = Date.now()): PlannedStopPhase => {
  if (new Date(stop.endAt).getTime() < now) return 'PAST';
  if (new Date(stop.startAt).getTime() <= now) return 'ONGOING';
  return 'UPCOMING';
};
