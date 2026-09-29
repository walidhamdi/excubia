import type { LearningMode, MachineStatus, StateCategory } from './machine.model';

export interface MachineDto {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly brand: string;
  readonly line: string | null;
  readonly zone: string;
  readonly status: MachineStatus;
  readonly matricule: string;
  /** Boitier branche sur la machine (relation 1-1), absent s'il n'y en a aucun. */
  readonly jetson?: JetsonOnMachineDto | null;
  readonly companyId: string;
  readonly zoneId: string | null;
  readonly assignedZone?: { readonly id: string; readonly name: string } | null;
  readonly lastEventAt?: string | null;
  readonly learningMode?: LearningMode;
  readonly sleepMode?: boolean;
  readonly sleepReason?: string | null;
  readonly sleepStartedAt?: string | null;
  readonly sleepExpectedEndAt?: string | null;
  readonly wakeMode?: 'NONE' | 'PENDING' | 'DONE';
  readonly wakePendingSince?: string | null;
  readonly sleepStartedFrom?: string | null;
  readonly sleepAutoWake?: boolean;
  /** La periode d'etat ouverte (0 ou 1 element), cf. DISPLAY_RELATIONS cote serveur. */
  readonly stateSpans?: readonly {
    readonly category: StateCategory;
    readonly startedAt: string;
    readonly reasonSource: string | null;
    readonly reasonCode: string | null;
  }[];
  readonly technicians?: readonly {
    readonly technician: { readonly id: string; readonly name: string; readonly email: string };
  }[];
}

/** `JETSON_ON_MACHINE` cote serveur (machines/machine-view.ts), `online` ajoute par le registre. */
export interface JetsonOnMachineDto {
  readonly id: string;
  readonly matricule: string;
  readonly label: string | null;
  readonly lastKnownIp: string | null;
  readonly online?: boolean;
  readonly lastHeartbeatAt?: string | null;
  readonly lastSeenAt?: string | null;
}

export interface AssignedTechnicianDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly assignedAt: string;
}
