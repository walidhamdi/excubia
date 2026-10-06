/** `GET /jetsons`, `GET /jetsons/:id` et toute ecriture qui renvoie le boitier (JETSON_VIEW + statut derive). */
export interface JetsonDto {
  readonly id: string;
  readonly matricule: string;
  readonly label: string | null;
  readonly companyId: string | null;
  readonly machineId: string | null;
  readonly lastKnownIp: string | null;
  readonly lastHeartbeatAt: string | null;
  readonly lastSeenAt: string | null;
  readonly source: string;
  readonly firstSeenAt?: string;
  readonly createdAt?: string;
  readonly machine?: {
    readonly id: string;
    readonly name: string;
    readonly zone: string | null;
    readonly companyId: string;
  } | null;
  readonly company?: { readonly id: string; readonly name: string; readonly slug: string } | null;
  readonly heartbeat?: {
    readonly status: string;
    readonly lastSeenAt: string;
    readonly uptimeSeconds: number;
    readonly cpuTempC: number | null;
  } | null;
  readonly status: string;
  readonly online: boolean;
}

/** `GET /jetsons/detected` — registre en memoire du serveur, jamais en base. */
export interface DetectedJetsonDto {
  readonly matricule: string;
  readonly label: string | null;
  readonly ip: string | null;
  readonly source: string;
  readonly sensors?: readonly string[] | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly online: boolean;
}

/** `GET /jetsons/:id/sensors` */
export interface JetsonSensorsDto {
  readonly declared: readonly string[];
  readonly observed: readonly { readonly type: string; readonly count: number; readonly lastAt: string | null }[];
  readonly since: string | null;
}

/** `GET /jetsons/:id/history` */
export interface JetsonAssignmentDto {
  readonly id: string;
  readonly machineId: string;
  readonly boundAt: string;
  readonly unboundAt: string | null;
  readonly machine?: { readonly id: string; readonly name: string; readonly zone: string | null } | null;
  readonly company?: { readonly id: string; readonly name: string; readonly slug: string } | null;
}

/** `POST /jetsons/:id/command` — accuse explicite, `delivered: false` tant qu'aucun canal n'existe. */
export interface JetsonCommandResultDto {
  readonly delivered: boolean;
  readonly command: string;
  readonly matricule: string;
  readonly reason?: string;
  readonly detail?: string;
}

/** Charge utile socket `jetson:presence` (mqtt-gateway/events.gateway.ts). */
export interface JetsonPresenceDto {
  readonly id: string;
  readonly matricule: string;
  readonly online: boolean;
  readonly lastSignalAt: string | null;
}
