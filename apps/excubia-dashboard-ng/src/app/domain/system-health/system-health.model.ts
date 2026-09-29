export type Level = 'ok' | 'warn' | 'danger' | 'unknown';

export interface ServerHealth {
  readonly uptimeSeconds: number;
  readonly nodeVersion: string;
  readonly platform: string;
  readonly heapUsedMb: number;
  readonly heapTotalMb: number;
  readonly rssMb: number;
  /** Tas utilise, 0–100. */
  readonly heapPercent: number;
  readonly heapLevel: Level;
}

export interface DatabaseCounts {
  readonly machines: number;
  readonly events: number;
  readonly repairOrders: number;
  readonly openRepairOrders: number;
  readonly users: number;
}

export interface JetsonVitals {
  readonly online: boolean;
  readonly ageSeconds: number;
  readonly uptimeSeconds: number;
  readonly cpuTempC: number | null;
  readonly cpuPercent: number | null;
  readonly memoryPercent: number | null;
  readonly tempLevel: Level;
  readonly cpuLevel: Level;
  readonly memoryLevel: Level;
  readonly cameras: number;
  readonly ocrActive: boolean;
}

/** Boitier lie a une machine, avec son dernier heartbeat s'il en a emis un. */
export interface EquippedMachine {
  readonly machineId: string;
  readonly machineName: string;
  readonly matricule: string;
  readonly zone: string | null;
  readonly ip: string | null;
  readonly sensors: readonly string[];
  readonly registeredAt: string | null;
  readonly machineStatus: string;
  /** Null : aucun heartbeat recu (ou lecture non autorisee). */
  readonly vitals: JetsonVitals | null;
}

export interface SystemHealth {
  readonly server: ServerHealth;
  readonly database: DatabaseCounts;
  readonly equipped: readonly EquippedMachine[];
  readonly unequipped: readonly {
    readonly id: string;
    readonly name: string;
    readonly zone: string | null;
  }[];
}
