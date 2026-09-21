import type { Role } from '@core/models/role.model';

/** Membre du personnel d'une usine. */
export interface StaffMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly role: Role;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
  readonly isActive: boolean;
  readonly companyId: string | null;
}

export interface CreateStaffMemberCommand {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly role: Role;
  readonly phone: string | null;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
  /** Exige du SUPER_ADMIN ; ignore pour les autres roles. */
  readonly companyId: string | null;
}
