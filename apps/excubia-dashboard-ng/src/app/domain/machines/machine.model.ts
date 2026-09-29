/** Zone assignee a une machine, telle qu'embarquee dans la machine. */
export interface MachineZoneRef {
  readonly id: string;
  readonly name: string;
}

export interface AssignedTechnician {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

/**
 * Machine industrielle.
 *
 * Le domaine gomme trois cicatrices de l'API :
 *  - `zone` (libelle texte) coexiste avec `zoneId` / `assignedZone` : on ne
 *    garde que la reference d'objet, le libelle etant derivable ;
 *  - le boitier est une entite a part (relation 1-1) : `jetson` vaut null
 *    tant qu'aucun boitier n'est branche sur la machine.
 */
export interface Machine {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly brand: string;
  readonly line: string | null;
  readonly status: MachineStatus;
  /** Identifiant historique de la machine. L'identite flashee est celle du BOITIER. */
  readonly matricule: string;
  readonly companyId: string;
  readonly zone: MachineZoneRef | null;
  readonly technicians: readonly AssignedTechnician[];
  /** Null tant qu'aucun boitier n'est branche sur la machine. */
  readonly jetson: MachineJetsonRef | null;
  /**
   * Etat MESURE (periode ouverte cote serveur). Plus juste que `status`, qui
   * ne connait ni la veille ni la perte de telemetrie. Null si inconnu.
   */
  readonly state: MachineState | null;
  /** Null si la machine n'est pas en veille. */
  readonly sleep: MachineSleep | null;
  readonly learningMode: LearningMode;
  /** ISO du dernier releve recu. */
  readonly lastEventAt: string | null;
}

export type StateCategory =
  'RUNNING' | 'IDLE' | 'ERROR' | 'PLANNED_STOP' | 'SLEEP' | 'TELEMETRY_LOSS';

export type LearningMode = 'SHADOW' | 'VALIDATION' | 'ACTIVE';

export interface MachineState {
  readonly category: StateCategory;
  /** ISO. */
  readonly since: string;
  readonly reasonCode: string | null;
}

export interface MachineSleep {
  readonly reason: string | null;
  readonly startedAt: string | null;
  /** Null = veille manuelle, sans echeance. */
  readonly expectedEndAt: string | null;
  /** Echeance depassee : le serveur attend une confirmation de reveil. */
  readonly wakePending: boolean;
  /** ISO, debut de l'attente de confirmation. */
  readonly wakePendingSince: string | null;
  /** Qui a endormi la machine : `ADMIN_DASHBOARD`, `TECH_JETSON`, `TECH_MOBILE`. */
  readonly startedFrom: string | null;
  readonly autoWake: boolean;
}

export interface MachineJetsonRef {
  readonly id: string;
  readonly matricule: string;
  /** Libelle du boitier, ou son matricule s'il n'a pas ete nomme. */
  readonly label: string;
  readonly lastKnownIp: string | null;
  /** Presence calculee par le serveur, avec le seuil de son registre. */
  readonly online: boolean;
  /** ISO, dernier signe de vie (heartbeat MQTT ou sonde HTTP), le plus recent des deux. */
  readonly lastSeenAt: string | null;
}

export const MACHINE_STATUSES = [
  'RUNNING',
  'IDLE',
  'ERROR',
  'OFF',
  'MAINTENANCE',
  'PLANNED_STOP',
] as const;

export type MachineStatus = (typeof MACHINE_STATUSES)[number];

export interface CreateMachineCommand {
  readonly name: string;
  readonly type: string;
  readonly brand: string;
  readonly line: string | null;
  readonly zoneId: string | null;
  /** Exige du SUPER_ADMIN ; ignore pour les autres roles. */
  readonly companyId: string | null;
}

export interface AssignZoneCommand {
  readonly machineId: string;
  readonly zoneId: string | null;
}

export interface AssignTechnicianCommand {
  readonly machineId: string;
  readonly technicianId: string;
}
