/** Indicateurs agreges d'une periode. Durees en MINUTES, MTBF en JOURS (unites serveur). */
export interface KpiSummary {
  readonly totalAlerts: number;
  readonly totalRepairOrders: number;
  readonly openRepairOrders: number;
  readonly resolvedRepairOrders: number;
  readonly downtimeMinutes: number;
  readonly mttrMinutes: number;
  readonly mtbfDays: number;
  readonly inconsistencies: number;
}

export interface DayCount {
  /** `YYYY-MM-DD` (jour UTC, calcule par le serveur). */
  readonly day: string;
  readonly count: number;
}

export interface DayMinutes {
  readonly day: string;
  readonly minutes: number;
}

export interface SensorTypeCount {
  readonly sensorType: string;
  readonly count: number;
  /** Part du total, 0–100 arrondie. */
  readonly share: number;
}

export interface MachineKpi {
  readonly machineId: string;
  readonly machineName: string;
  readonly zone: string | null;
  readonly brand: string;
  readonly repairOrders: number;
  readonly downtimeMinutes: number;
  readonly mttrMinutes: number;
  readonly status: string;
}

export interface TechnicianKpi {
  readonly userId: string;
  readonly userName: string;
  readonly zone: string | null;
  readonly repairOrders: number;
  readonly resolved: number;
  readonly mttrMinutes: number;
  /** Part des ordres verifies conformes, 0–100. */
  readonly successRate: number;
  readonly inconsistencies: number;
}

export interface AnalyticsKpis {
  readonly summary: KpiSummary;
  readonly alertsByDay: readonly DayCount[];
  readonly downtimeByDay: readonly DayMinutes[];
  readonly alertsByType: readonly SensorTypeCount[];
  readonly machines: readonly MachineKpi[];
  readonly technicians: readonly TechnicianKpi[];
}

/** Filtres de `GET /analytics/kpis`. `null` = pas de filtre. */
export interface KpiQuery {
  /** ISO 8601. */
  readonly from: string | null;
  readonly to: string | null;
  /** LIBELLE de zone : le serveur filtre sur `Machine.zone` (texte). */
  readonly zone: string | null;
  readonly machineId: string | null;
  readonly userId: string | null;
  readonly priority: string | null;
}

/** Une machine ayant des ordres de reparation, avec son ordre le plus recent. */
export interface RepairOrderDigestRow {
  readonly machineId: string;
  readonly machineName: string;
  readonly zone: string | null;
  readonly count: number;
  readonly highestPriority: string;
  /** ISO. */
  readonly latestAt: string;
  readonly latestPreview: string | null;
  readonly latestErrorCode: string | null;
}

export interface RepairOrderDigest {
  readonly rows: readonly RepairOrderDigestRow[];
  readonly totalOrders: number;
}

export interface UserOption {
  readonly id: string;
  readonly name: string;
}
