/**
 * Cles de permission connues du serveur.
 *
 * Copie du catalogue `apps/excubia-server/src/rbac/permissions.catalog.ts`. Le
 * serveur reste la source de verite : l'utilisateur recoit SA liste dans
 * `GET /auth/me`, et c'est elle seule que l'interface consulte. Cette union ne
 * sert qu'a faire echouer la compilation sur une cle mal orthographiee — une
 * cle absente d'ici n'est jamais accordee, elle est simplement introuvable.
 *
 * Si le catalogue serveur change, recopier la liste (63 cles au 2026-09-29).
 */
export const PERMISSIONS = [
  'company:read',
  'company:create',
  'company:update',
  'company:rotate-enrollment-token',
  'jetson:create',
  'jetson:delete',
  'jetson:allocate',
  'jetson:adopt',
  'jetson:read-detected',
  'auditlog:read-platform',
  'zone:read',
  'zone:create',
  'zone:update',
  'zone:delete',
  'machine:read',
  'machine:create',
  'machine:update',
  'machine:delete',
  'machine:bind-zone',
  'machine:assign-technician',
  'machine:sleep',
  'machine:reset',
  'jetson:read',
  'jetson:update',
  'jetson:bind-machine',
  'jetson:command',
  'event:read',
  'event:create',
  'ticket:read',
  'ticket:create',
  'ticket:update',
  'ticket:assign',
  'ticket:close',
  'ticket:verify',
  'reinforcement:request',
  'reinforcement:respond',
  'validation:read',
  'validation:answer',
  'validation:read-all',
  'escalation:read',
  'escalation:manage',
  'escalation:trigger',
  'plannedstop:read',
  'plannedstop:create',
  'plannedstop:delete',
  'knowledge:read',
  'knowledge:create',
  'knowledge:update',
  'knowledge:delete',
  'knowledge:validate',
  'user:read',
  'user:create',
  'user:update',
  'user:delete',
  'role:read',
  'role:manage',
  'role:assign',
  'auditlog:read',
  'analytics:read',
  'systemhealth:read',
  'learning:manage',
  'ml:baseline-freeze',
  'upload:create',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
