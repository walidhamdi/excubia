import type { Role } from '@core/models/role.model';

/** Membre du personnel d'une usine. */
export interface StaffMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  /** Enum historique : ne sert plus qu'a l'isolation des donnees cote serveur. */
  readonly role: Role;
  /** Role dynamique attribue, a afficher tel quel quand il existe. */
  readonly roleId: string | null;
  readonly roleName: string | null;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
  readonly isActive: boolean;
  readonly companyId: string | null;
}

export interface CreateStaffMemberCommand {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  /** Role systeme par son enum ; absent, le serveur retient TECHNICIAN. */
  readonly role: Role | null;
  readonly phone: string | null;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
  /** Exige du SUPER_ADMIN ; ignore pour les autres roles. */
  readonly companyId: string | null;
}

/**
 * Edition d'une fiche. Ni role ni societe : le role a sa propre route
 * (`role:assign`, distincte de `user:update`), et changer de societe n'est pas
 * une edition. Mot de passe `null` = inchange.
 */
export interface UpdateStaffMemberCommand {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly password: string | null;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
}

/** Role attribuable (systeme ou personnalise de la societe). */
export interface AssignableRole {
  readonly id: string;
  readonly slug: string | null;
  readonly name: string;
  readonly isSystem: boolean;
  readonly permissions: readonly string[];
}
