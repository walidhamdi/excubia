/** `GET /escalation/planned-stops` — la machine est incluse en entier (`include: { machine: true }`). */
export interface PlannedStopDto {
  readonly id: string;
  readonly machineId: string;
  readonly type: string;
  readonly description: string | null;
  readonly startAt: string;
  readonly endAt: string;
  readonly isRecurring?: boolean;
  readonly createdBy?: string;
  readonly createdAt?: string;
  readonly machine?: {
    readonly id: string;
    readonly name: string;
    readonly companyId?: string;
    readonly zone?: string | null;
  } | null;
}

/** Corps de `POST /escalation/planned-stops` — `plannedStopSchema`, sans `createdBy` (pris du jeton). */
export interface CreatePlannedStopBodyDto {
  readonly machineId: string;
  readonly type: string;
  readonly description?: string;
  readonly startAt: string;
  readonly endAt: string;
}
