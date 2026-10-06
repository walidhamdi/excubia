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

export type AiLinkStatus =
  | 'not_configured'
  | 'unreachable'
  | 'model_unavailable'
  | 'not_answering'
  | 'ok';

/** Le modele IA (sidecar ML) : lie ? repond ? et ce qu'en voit le pipeline. */
export interface AiHealth {
  readonly status: AiLinkStatus;
  readonly level: Level;
  readonly url: string;
  readonly modelVersion: string | null;
  readonly probeLatencyMs: number | null;
  readonly error: string | null;
  /** Faux : le pipeline n'appelle pas le modele, quel que soit son etat. */
  readonly scoringEnabled: boolean;
  readonly mode: string;
  /** ISO : scoring reel en pause jusqu'a cette heure. Null = disjoncteur ferme. */
  readonly breakerOpenUntil: string | null;
  readonly lastScoredWindowAt: string | null;
  readonly unscoredCount: number;
  readonly unscoredSinceMinutes: number;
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
  /** Null : `/ml/status` n'a pas repondu — etat inconnu, pas « en panne ». */
  readonly ai: AiHealth | null;
}
