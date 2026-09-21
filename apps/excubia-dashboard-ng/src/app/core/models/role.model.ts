/**
 * Les cinq roles du serveur. `ADMIN` a ete renomme `CLIENT_ADMIN` lors du lot
 * multi-tenant : aucune valeur historique ne subsiste.
 */
export const ROLES = [
  'SUPER_ADMIN',
  'CLIENT_ADMIN',
  'SUPERVISOR',
  'CONTROLLER',
  'TECHNICIAN',
] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  SUPER_ADMIN: 'Super Admin',
  CLIENT_ADMIN: 'Admin usine',
  SUPERVISOR: 'Superviseur',
  CONTROLLER: 'Controleur',
  TECHNICIAN: 'Technicien',
};

/**
 * Roles qu'un CLIENT_ADMIN peut attribuer a son personnel. Miroir exact de
 * `CLIENT_ADMIN_GRANTABLE` cote serveur : ni SUPER_ADMIN ni CLIENT_ADMIN. La
 * creation d'un CLIENT_ADMIN passe par la creation de societe.
 */
export const STAFF_ROLES: readonly Role[] = ['TECHNICIAN', 'CONTROLLER', 'SUPERVISOR'];
