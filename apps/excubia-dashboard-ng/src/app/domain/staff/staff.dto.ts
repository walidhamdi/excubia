import type { Role } from '@core/models/role.model';

export interface StaffMemberDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly role: Role;
  readonly zone: string | null;
  readonly skills: readonly string[];
  readonly isActive: boolean;
  readonly companyId: string | null;
  readonly createdAt?: string;
  /** Role dynamique (RBAC v2) ; absent sur les comptes anterieurs a la migration. */
  readonly roleId?: string | null;
  readonly roleRef?: { readonly id: string; readonly name: string } | null;
}

/** Ligne de `GET /roles` — seuls les champs utiles a l'attribution sont lus. */
export interface AccessRoleDto {
  readonly id: string;
  readonly slug: string | null;
  readonly name: string;
  readonly companyId: string | null;
  readonly isSystem: boolean;
  readonly permissions: readonly string[];
}
