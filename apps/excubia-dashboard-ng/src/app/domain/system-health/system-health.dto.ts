/** `GET /analytics/health` (analytics.service.ts#getSystemHealth). */
export interface SystemHealthDto {
  readonly server: {
    readonly uptime: number;
    readonly nodeVersion: string;
    readonly platform: string;
    readonly memoryUsage: {
      readonly rss?: number;
      readonly heapTotal?: number;
      readonly heapUsed?: number;
    };
  };
  readonly database: {
    readonly totalMachines: number;
    readonly totalEvents: number;
    readonly totalTickets: number;
    readonly openTickets: number;
    readonly totalUsers: number;
  };
  readonly jetsons: readonly {
    readonly machineId: string;
    readonly machineName: string;
    readonly matricule: string;
    readonly zone: string | null;
    readonly ip: string | null;
    /** Texte libre de `Machine.config` : le type n'est pas garanti. */
    readonly sensors: unknown;
    readonly registeredAt?: string | null;
    readonly status: string;
  }[];
  readonly machinesWithoutJetson: readonly {
    readonly id: string;
    readonly name: string;
    readonly zone: string | null;
  }[];
}

/** `GET /machines/heartbeats` (machine-heartbeat.service.ts#getAllHeartbeats). */
export interface HeartbeatDto {
  readonly jetsonId: string;
  readonly uptimeSeconds: number;
  readonly cpuTempC: number | null;
  readonly cpuPercent: number | null;
  readonly memoryPercent: number | null;
  readonly camerasConfigured: number;
  readonly ocrActive: boolean;
  readonly lastSeenAt: string;
  readonly ageSeconds: number;
  readonly online: boolean;
  readonly matricule: string;
  readonly machine: { readonly id: string } | null;
}

/** `GET /ml/status` (ml-metrics.service.ts#status). */
export interface MlStatusDto {
  readonly scoringEnabled: boolean;
  readonly mode: string;
  readonly sidecar: {
    readonly status: 'not_configured' | 'unreachable' | 'model_unavailable' | 'not_answering' | 'ok';
    readonly url: string;
    readonly modelVersion: string | null;
    readonly probeLatencyMs: number | null;
    readonly error: string | null;
    readonly checkedAt: string;
  };
  readonly breaker: {
    readonly open: boolean;
    readonly openUntil: string | null;
    readonly consecutiveFailures: number;
  };
  readonly lastScoredWindowAt: string | null;
  readonly unscoredWindows: { readonly count: number; readonly sinceMinutes: number };
}
