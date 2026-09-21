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
 *  - `config.jetsonIp` doublonne `lastKnownIp` : une seule adresse ici ;
 *  - l'absence d'adresse signifie "aucun Jetson ne s'est enrole sur ce
 *    matricule", notion metier qu'on nomme explicitement `isLinked`.
 */
export interface Machine {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly brand: string;
  readonly line: string | null;
  readonly status: MachineStatus;
  /** Identite STABLE, a flasher sur le Jetson. Jamais l'adresse IP. */
  readonly matricule: string;
  readonly companyId: string;
  readonly zone: MachineZoneRef | null;
  readonly technicians: readonly AssignedTechnician[];
  readonly jetson: {
    readonly lastKnownIp: string | null;
    /** Faux tant qu'aucun Jetson ne s'est enrole avec ce matricule. */
    readonly isLinked: boolean;
  };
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
