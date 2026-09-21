import type { Role } from '@core/models/role.model';

/**
 * Ce qu'un utilisateur peut FAIRE, exprime en intentions metier.
 *
 * Les composants raisonnent en capacites, jamais en roles : `canCreateCompany`
 * plutot que `role === 'SUPER_ADMIN'`. Le jour ou le serveur exposera de vraies
 * permissions, seule la table ci-dessous change — pas une seule vue.
 */
export const CAPABILITIES = [
  'company:read',
  'company:create',
  'zone:read',
  'zone:manage',
  'machine:read',
  'machine:manage',
  'machine:assign',
  'staff:read',
  'staff:manage',
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/**
 * Miroir de la matrice appliquee par le serveur. Ce n'est PAS la securite —
 * le serveur reste seul juge et repond 403/404 — c'est ce qui evite de
 * proposer une action vouee a echouer.
 *
 * SUPER_ADMIN n'a deliberement pas tous les droits : il ne peut pas creer de
 * zone, machine ou personnel sans avoir designe une societe cible. Cette
 * nuance est portee par le slice tenant, pas ici.
 */
const CAPABILITIES_BY_ROLE: Readonly<Record<Role, readonly Capability[]>> = {
  SUPER_ADMIN: [
    'company:read',
    'company:create',
    'zone:read',
    'zone:manage',
    'machine:read',
    'machine:manage',
    'machine:assign',
    'staff:read',
    'staff:manage',
  ],
  CLIENT_ADMIN: [
    'zone:read',
    'zone:manage',
    'machine:read',
    'machine:manage',
    'machine:assign',
    'staff:read',
    'staff:manage',
  ],
  SUPERVISOR: ['zone:read', 'machine:read', 'staff:read'],
  CONTROLLER: ['zone:read', 'machine:read', 'staff:read'],
  TECHNICIAN: ['machine:read'],
};

export const capabilitiesOf = (role: Role | null): readonly Capability[] =>
  role ? CAPABILITIES_BY_ROLE[role] : [];
