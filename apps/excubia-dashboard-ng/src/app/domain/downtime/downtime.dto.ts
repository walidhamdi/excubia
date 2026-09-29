/** `GET /downtime/summary` */
export interface DowntimeSummaryDto {
  readonly periodSec: number;
  readonly observedSec: number;
  readonly unobservedSec: number;
  readonly byCategory: readonly {
    readonly category: string;
    readonly sec: number;
    readonly spans: number;
  }[];
  readonly byReason: readonly {
    readonly reasonSource: string | null;
    readonly reasonCode: string | null;
    readonly sec: number;
    readonly spans: number;
  }[];
  readonly availabilityObserved: number | null;
  readonly availabilityWallClock: number | null;
}

/** `MachineStateSpan` Prisma, tel que renvoye par `/downtime/spans` et `/downtime/machines/:id/current`. */
export interface StateSpanDto {
  readonly id: string;
  readonly machineId: string;
  readonly category: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly durationSec: number | null;
  readonly reasonSource: string | null;
  readonly reasonCode: string | null;
  readonly closedByRecovery?: boolean;
}

/** `GET /downtime/machines/:id/current` */
export interface CurrentStateDto {
  readonly machineId: string;
  readonly span: StateSpanDto | null;
  readonly sinceSec: number | null;
}
