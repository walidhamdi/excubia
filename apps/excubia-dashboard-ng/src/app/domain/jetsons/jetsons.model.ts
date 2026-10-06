/**
 * Statut DERIVE par le serveur (jamais stocke) : allocation puis affectation.
 * Chaine ouverte : une valeur plus recente que ce client reste affichable.
 */
export type JetsonStatus = 'UNALLOCATED' | 'AVAILABLE' | 'BOUND' | (string & {});

/** Boitier edge de la flotte. */
export interface Jetson {
  readonly id: string;
  /** Identite flashee sur l'appareil — non modifiable apres declaration/adoption. */
  readonly matricule: string;
  readonly label: string | null;
  /** Libelle, ou debut du matricule si le boitier n'a pas ete nomme. */
  readonly displayName: string;
  readonly status: JetsonStatus;
  readonly online: boolean;
  /** ISO du plus recent des deux signes de vie (heartbeat MQTT, sonde HTTP). */
  readonly lastSignalAt: string | null;
  readonly lastKnownIp: string | null;
  readonly source: string;
  readonly companyId: string | null;
  readonly companyName: string | null;
  readonly machine: JetsonMachineRef | null;
  readonly health: JetsonHealth | null;
}

export interface JetsonMachineRef {
  readonly id: string;
  readonly name: string;
  readonly zone: string | null;
}

export interface JetsonHealth {
  readonly uptimeSeconds: number;
  readonly cpuTempC: number | null;
}

/** Bascule de presence poussee en temps reel. */
export interface JetsonPresence {
  readonly id: string;
  readonly online: boolean;
  readonly lastSignalAt: string | null;
}

/** Boitier vu sur le reseau mais pas encore adopte. */
export interface DetectedJetson {
  readonly matricule: string;
  readonly label: string | null;
  readonly ip: string | null;
  readonly source: string;
  readonly sensors: readonly string[];
  readonly lastSeenAt: string;
  readonly online: boolean;
}

/**
 * Ligne du diagnostic capteurs :
 *  - `ok` : declare et observe ;
 *  - `undeclared` : observe sans avoir ete annonce ;
 *  - `silent` : annonce mais jamais recu — typiquement un cable debranche.
 */
export type SensorDiagnostic = 'ok' | 'undeclared' | 'silent';

export interface JetsonSensorRow {
  readonly type: string;
  readonly count: number;
  readonly lastAt: string | null;
  readonly diagnostic: SensorDiagnostic;
}

export interface JetsonSensorReport {
  readonly declared: readonly string[];
  /** Debut de l'affectation en cours ; null si le boitier n'est lie a rien. */
  readonly since: string | null;
  readonly rows: readonly JetsonSensorRow[];
}

export interface JetsonAssignment {
  readonly id: string;
  readonly machineName: string;
  readonly zone: string | null;
  readonly companyName: string | null;
  readonly boundAt: string;
  readonly unboundAt: string | null;
  readonly current: boolean;
}

export const JETSON_COMMANDS = ['power', 'refresh', 'check-sensors'] as const;
export type JetsonCommand = (typeof JETSON_COMMANDS)[number];

export interface JetsonCommandResult {
  readonly command: string;
  readonly delivered: boolean;
  /** Explication du serveur — affichee telle quelle, jamais maquillee en succes. */
  readonly detail: string | null;
}

export interface DeclareJetsonCommand {
  readonly label: string | null;
  /** Vide : le serveur genere le matricule a flasher. */
  readonly matricule: string | null;
  /** Null : le boitier rejoint le pool plateforme. */
  readonly companyId: string | null;
}

export interface AdoptJetsonCommand {
  readonly matricule: string;
  readonly label: string | null;
  readonly companyId: string | null;
}
