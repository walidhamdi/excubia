import type { EventDto } from '@domain/events/event.dto';

/** `GET /machines/:id/heartbeat` — deux formes : un rapport, ou la raison de son absence. */
export type HeartbeatDto =
  | { readonly online: false; readonly reason: 'no_jetson_bound' | 'no_heartbeat' }
  | {
      readonly online: boolean;
      readonly reason?: undefined;
      readonly status: string;
      readonly lastSeenAt: string;
      readonly ageSeconds: number;
      readonly uptimeSeconds: number;
      readonly cpuTempC: number | null;
      readonly cpuPercent: number | null;
      readonly memoryPercent: number | null;
      readonly camerasConfigured: number;
      readonly ocrActive: boolean;
      readonly lastKnownIp: string | null;
      readonly lastHeartbeatAt: string | null;
      readonly lastProbedAt: string | null;
    };

/** `GET /machines/:id/timeline` */
export interface TimelinePageDto {
  readonly items: readonly EventDto[];
  readonly total: number;
  readonly skip: number;
  readonly take: number;
}

/** `GET /machines/:id/fault-history` */
export interface FaultRecordDto {
  readonly id: string;
  readonly errorCode: string | null;
  readonly description: string | null;
  readonly priority: string;
  readonly status: string;
  readonly metric: string | null;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
  readonly closedAt: string | null;
  readonly minutesToResolve: number | null;
  readonly resolvedBy: string | null;
  readonly report: string | null;
  readonly actionTaken: string | null;
  readonly partsUsed: readonly string[] | null;
  readonly photos: readonly string[] | null;
  readonly audio: string | null;
  readonly feedbackType: string | null;
}

/** `PlannedStop` Prisma. */
export interface PlannedStopDto {
  readonly id: string;
  readonly machineId: string;
  readonly type: string;
  readonly description: string | null;
  readonly startAt: string;
  readonly endAt: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

/** `GET /jetsons/available` — projection JETSON_VIEW + statut derive. */
export interface AvailableJetsonDto {
  readonly id: string;
  readonly matricule: string;
  readonly label: string | null;
  readonly lastKnownIp: string | null;
  readonly online?: boolean;
}

/** `GET /repair-orders?machineId=` — seuls les champs lus ici. */
export interface MachineRepairOrderDto {
  readonly id: string;
  readonly status: string;
  readonly priority: string;
  readonly description: string | null;
  readonly errorCode: string | null;
  readonly createdAt: string;
}

/** `GET /machines/:id/learning-status` (null si la machine n'existe pas). */
export interface LearningStatusDto {
  readonly mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE';
  readonly progress: number;
  readonly daysRemaining: number;
  readonly durationDays: number | null;
  readonly eventsObserved: number | null;
  readonly cyclesObserved: number | null;
  readonly startedAt: string | null;
  readonly ready: boolean;
}

/** `GET http://<jetson>:8080/api/cameras` — servi par le boitier, pas par l'API. */
export interface JetsonCamerasDto {
  readonly cameras?: readonly {
    readonly id: string;
    readonly role?: string;
    readonly label?: string;
    readonly status?: string;
    readonly port?: number;
    readonly device?: number | string;
  }[];
}
