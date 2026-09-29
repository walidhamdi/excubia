import { ROLE_LABELS, STAFF_ROLES, type Role } from '@core/models/role.model';
import type { AssignableRole, StaffMember } from '@domain/staff/staff-member.model';

/**
 * Choix de role dans le formulaire du personnel — logique pure, testee.
 *
 * Deux chemins cote serveur :
 * - un role SYSTEME se designe a la creation par son enum (`POST /users
 *   { role }`) : le serveur resout le role dynamique correspondant, sans
 *   exiger `role:assign` ;
 * - un role PERSONNALISE, ou tout changement ulterieur, passe par
 *   `POST /roles/assign/:userId`, qui exige `role:assign`.
 */
export interface RoleOption {
  /** Cle de l'option : id du role, ou `legacy:<ENUM>` en repli. */
  readonly value: string;
  readonly label: string;
  readonly roleId: string | null;
  /** Enum systeme correspondant, s'il existe. */
  readonly legacyRole: Role | null;
  /** L'acteur ne detient pas toutes ses permissions : le serveur refuserait (anti-escalade). */
  readonly outOfReach: boolean;
  readonly isSystem: boolean;
}

const LEGACY_BY_SLUG: Readonly<Record<string, Role>> = {
  technician: 'TECHNICIAN',
  controller: 'CONTROLLER',
  supervisor: 'SUPERVISOR',
  client_admin: 'CLIENT_ADMIN',
};

/**
 * Options de role. Sans `GET /roles` (droit `role:read` absent, ou echec), on
 * retombe sur les trois roles systeme attribuables par leur enum.
 */
export const buildRoleOptions = (
  roles: readonly AssignableRole[],
  granted: ReadonlySet<string>,
): RoleOption[] => {
  if (!roles.length) {
    return STAFF_ROLES.map((role) => ({
      value: `legacy:${role}`,
      label: ROLE_LABELS[role],
      roleId: null,
      legacyRole: role,
      outOfReach: false,
      isSystem: true,
    }));
  }
  return (
    roles
      // Le Super Admin n'existe que par le seed : jamais attribuable.
      .filter((role) => role.slug !== 'super_admin')
      .map((role) => {
        const outOfReach = !role.permissions.every((permission) => granted.has(permission));
        return {
          value: role.id,
          label: outOfReach ? `${role.name} — hors de votre portée` : role.name,
          roleId: role.id,
          legacyRole: role.isSystem && role.slug ? (LEGACY_BY_SLUG[role.slug] ?? null) : null,
          outOfReach,
          isSystem: role.isSystem,
        };
      })
  );
};

/** Une option est-elle choisissable dans ce contexte ? */
export const isRoleSelectable = (option: RoleOption, mode: 'create' | 'edit', canAssign: boolean): boolean => {
  if (option.outOfReach) return false;
  if (canAssign) return option.roleId !== null || mode === 'create';
  // Sans `role:assign`, seul l'enum systeme a la creation reste possible.
  return mode === 'create' && option.legacyRole !== null;
};

/** Option pre-selectionnee a la creation : Technicien, a defaut la premiere choisissable. */
export const defaultRoleValue = (options: readonly RoleOption[], canAssign: boolean): string | null =>
  (
    options.find((option) => option.legacyRole === 'TECHNICIAN' && isRoleSelectable(option, 'create', canAssign)) ??
    options.find((option) => isRoleSelectable(option, 'create', canAssign))
  )?.value ?? null;

/** Valeur courante d'un membre dans la liste d'options. */
export const memberRoleValue = (member: StaffMember, options: readonly RoleOption[]): string | null =>
  (member.roleId && options.find((option) => option.roleId === member.roleId)?.value) ||
  options.find((option) => option.roleId === null && option.legacyRole === member.role)?.value ||
  null;

export interface CreateRolePlan {
  /** Enum a transmettre dans `POST /users`. */
  readonly role: Role | null;
  /** Role a attribuer ensuite via `/roles/assign`. */
  readonly assignRoleId: string | null;
}

export const planRoleOnCreate = (option: RoleOption | undefined, canAssign: boolean): CreateRolePlan => {
  if (!option) return { role: null, assignRoleId: null };
  if (option.legacyRole) return { role: option.legacyRole, assignRoleId: null };
  return { role: null, assignRoleId: canAssign ? option.roleId : null };
};

/** Role a attribuer apres une edition, ou `null` s'il n'y a rien a changer. */
export const planRoleOnEdit = (
  member: StaffMember,
  option: RoleOption | undefined,
  canAssign: boolean,
): string | null => {
  if (!canAssign || !option?.roleId || option.roleId === member.roleId) return null;
  return option.roleId;
};

/** Libelle affiche : le role dynamique quand il existe, l'enum sinon. */
export const roleLabelOf = (member: StaffMember): string => member.roleName ?? ROLE_LABELS[member.role] ?? member.role;
