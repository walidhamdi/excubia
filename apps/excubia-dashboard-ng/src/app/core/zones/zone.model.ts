/** Zone d'usine, rattachee a une societe. */
export interface Zone {
  readonly id: string;
  readonly name: string;
  readonly companyId: string;
  readonly machineCount: number;
  /** Renseigne uniquement pour un SUPER_ADMIN consultant plusieurs societes. */
  readonly companyName: string | null;
}

export interface CreateZoneCommand {
  readonly name: string;
  /** Exige du SUPER_ADMIN, ignore pour les autres roles (le serveur impose la leur). */
  readonly companyId: string | null;
}

export interface RenameZoneCommand {
  readonly id: string;
  readonly name: string;
}
