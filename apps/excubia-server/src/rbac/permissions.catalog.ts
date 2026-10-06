/**
 * LE CATALOGUE DES PERMISSIONS.
 *
 * Source de vérité UNIQUE, en code, versionnée avec lui. La base ne peut pas
 * inventer un droit : un rôle ne porte que des clés listées ici, et une clé
 * absente d'ici n'est vérifiée nulle part.
 *
 * C'est le sens de « les permissions vivent dans le CODE, les rôles vivent en
 * DONNÉES ». Une table de permissions en base serait le miroir d'une vérité qui
 * vit ailleurs — et un miroir dérive.
 *
 * PLATEFORME vs SOCIÉTÉ. Une permission `platform` ne peut JAMAIS figurer sur
 * un rôle rattaché à une société, quel que soit celui qui l'y met. C'est une
 * règle structurelle, en plus de la règle « on n'accorde que ce qu'on possède ».
 *
 * Chaque description est écrite pour être lue par quelqu'un qui n'est pas
 * technicien : c'est le texte que l'interface affiche à côté de la case.
 */

export type PermissionScope = 'platform' | 'company';

export interface PermissionDef {
  readonly key: string;
  /** Regroupement affiché dans la matrice. */
  readonly resource: string;
  readonly label: string;
  readonly scope: PermissionScope;
}

/** Libellés de ressources, pour les en-têtes de la matrice. */
export const RESOURCE_LABELS: Record<string, string> = {
  company: '🏢 Sociétés clientes',
  zone: '📍 Zones',
  machine: '⚙️ Machines',
  jetson: '📡 Boîtiers',
  event: '📈 Relevés capteurs',
  ticket: '🎫 Tickets d’intervention',
  reinforcement: '🤝 Renforts',
  validation: '✅ Demandes de validation',
  escalation: '🔔 Escalade',
  plannedstop: '🗓️ Arrêts planifiés',
  knowledge: '📚 Base de connaissances',
  user: '👥 Personnel',
  role: '🔐 Rôles & permissions',
  auditlog: '📋 Journaux',
  analytics: '📊 Analyses',
  systemhealth: '🩺 Santé système',
  learning: '🧠 Apprentissage',
  ml: '🤖 Modèle ML',
  upload: '📎 Pièces jointes',
};

const p = (
  key: string,
  label: string,
  scope: PermissionScope = 'company',
): PermissionDef => ({ key, resource: key.split(':')[0], label, scope });

export const PERMISSIONS: readonly PermissionDef[] = [
  // ---- PLATEFORME ---------------------------------------------------------
  p('company:read', 'Voir la liste des sociétés clientes', 'platform'),
  p('company:create', 'Créer une société cliente et son compte administrateur', 'platform'),
  p('company:update', 'Modifier une société cliente', 'platform'),
  p('company:rotate-enrollment-token', "Régénérer le secret d’enrôlement d’une société", 'platform'),
  p('jetson:create', 'Déclarer un boîtier dans le stock de la plateforme', 'platform'),
  p('jetson:delete', 'Supprimer définitivement un boîtier', 'platform'),
  p('jetson:allocate', 'Attribuer un boîtier à une société, ou le reprendre', 'platform'),
  p('jetson:adopt', 'Adopter ou ignorer un boîtier détecté', 'platform'),
  p('jetson:read-detected', 'Voir les boîtiers détectés pas encore configurés', 'platform'),
  p('auditlog:read-platform', 'Consulter les journaux de toutes les sociétés', 'platform'),

  // ---- SOCIÉTÉ ------------------------------------------------------------
  p('zone:read', 'Voir les zones de l’usine'),
  p('zone:create', 'Créer une zone'),
  p('zone:update', 'Renommer une zone'),
  p('zone:delete', 'Supprimer une zone'),

  p('machine:read', 'Voir les machines et leur état'),
  p('machine:create', 'Déclarer une machine'),
  p('machine:update', 'Modifier une machine'),
  p('machine:delete', 'Supprimer une machine'),
  p('machine:bind-zone', 'Rattacher une machine à une zone'),
  p('machine:assign-technician', 'Affecter ou retirer un technicien sur une machine'),
  p('machine:sleep', 'Mettre une machine en veille et la réveiller'),
  p('machine:reset', 'Réinitialiser l’état d’une machine bloquée'),

  p('jetson:read', 'Voir les boîtiers de la société et leurs capteurs'),
  p('jetson:update', 'Renommer un boîtier'),
  p('jetson:bind-machine', 'Brancher ou débrancher un boîtier sur une machine'),
  p('jetson:command', 'Envoyer une commande à un boîtier'),

  p('event:read', 'Consulter les relevés des capteurs'),
  p('event:create', 'Enregistrer un relevé'),

  p('ticket:read', 'Consulter les tickets d’intervention'),
  p('ticket:create', 'Ouvrir un ticket manuellement'),
  p('ticket:update', 'Démarrer une intervention, saisir un rapport'),
  p('ticket:assign', 'Affecter un ticket à un intervenant'),
  p('ticket:close', 'Clôturer un ticket'),
  p('ticket:verify', 'Valider la remise en service après réparation'),
  // Pas de `ticket:delete`, et ce n'est pas un oubli : un ticket est la trace
  // d'une intervention. Aucune permission ne peut donc l'effacer — la règle
  // est portée par le catalogue, pas par la discipline de l'interface.

  p('reinforcement:request', 'Demander du renfort sur une intervention'),
  p('reinforcement:respond', 'Répondre à une demande de renfort'),

  p('validation:read', 'Voir les demandes de validation qui lui sont adressées'),
  p('validation:answer', 'Répondre à une demande de validation'),
  p('validation:read-all', 'Voir toutes les demandes de validation de la société'),

  p('escalation:read', 'Consulter les règles d’escalade et leur historique'),
  p('escalation:manage', 'Créer, modifier et supprimer les règles d’escalade'),
  p('escalation:trigger', 'Déclencher manuellement une escalade'),

  p('plannedstop:read', 'Consulter les arrêts programmés'),
  p('plannedstop:create', 'Planifier un arrêt'),
  p('plannedstop:delete', 'Annuler un arrêt planifié'),

  p('knowledge:read', 'Consulter la base de connaissances'),
  p('knowledge:create', 'Rédiger une fiche'),
  p('knowledge:update', 'Corriger une fiche'),
  p('knowledge:delete', 'Supprimer une fiche'),
  p('knowledge:validate', 'Valider une fiche'),

  p('user:read', 'Voir le personnel'),
  p('user:create', 'Créer un membre du personnel'),
  p('user:update', 'Modifier un membre du personnel'),
  p('user:delete', 'Supprimer un membre du personnel'),

  p('role:read', 'Voir les rôles et leurs permissions'),
  p('role:manage', 'Créer, modifier et supprimer des rôles personnalisés'),
  p('role:assign', 'Attribuer un rôle à un membre du personnel'),

  p('auditlog:read', 'Consulter les journaux de sa société'),
  p('analytics:read', 'Consulter les indicateurs et exports'),
  // PLATEFORME : etat du modele IA, du sidecar ML et du parc — l'affaire de
  // l'exploitant, pas des societes clientes.
  p('systemhealth:read', 'Consulter la santé du système et du modèle IA', 'platform'),
  p('learning:manage', 'Piloter le mode d’apprentissage d’une machine'),
  // PLATEFORME : une baseline gelee ne se remplace pas (EXCUBIA-21). Une
  // reference ratee fausserait chaque score de la machine, sans recours.
  p('ml:baseline-freeze', 'Geler la baseline ML d’une machine (irréversible)', 'platform'),
  p('upload:create', 'Joindre une photo ou un audio à un ticket'),
] as const;

export const PERMISSION_KEYS: readonly string[] = PERMISSIONS.map((x) => x.key);
const KEY_SET = new Set(PERMISSION_KEYS);
const PLATFORM_SET = new Set(
  PERMISSIONS.filter((x) => x.scope === 'platform').map((x) => x.key),
);

export const isKnownPermission = (key: string): boolean => KEY_SET.has(key);
export const isPlatformPermission = (key: string): boolean => PLATFORM_SET.has(key);

export const COMPANY_PERMISSIONS: readonly string[] = PERMISSIONS.filter(
  (x) => x.scope === 'company',
).map((x) => x.key);

// ---------------------------------------------------------------------------
// Rôles système
// ---------------------------------------------------------------------------

/**
 * Portée des DONNÉES — orthogonale aux permissions.
 *
 * Les permissions disent QUELLES ACTIONS ; la portée dit SUR QUELLES DONNÉES.
 * Les deux se composent, l'une ne remplace jamais l'autre. C'est cette colonne
 * qui reprend le seul rôle que l'ancien enum jouait légitimement : l'isolation
 * tenant (SUPER_ADMIN traverse les sociétés, un technicien ne voit que ses
 * machines assignées).
 */
export type DataScope = 'PLATFORM' | 'COMPANY' | 'ASSIGNED_ONLY';

export interface SystemRoleDef {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly scopeKind: DataScope;
  /**
   * Valeur conservée dans `User.role`. L'enum n'autorise plus rien — il ne
   * sert QUE d'ancre d'isolation (TenantPrisma, rooms socket, narrowing
   * technicien), et sa valeur est désormais dérivée du rôle.
   */
  readonly legacyEnum: 'SUPER_ADMIN' | 'CLIENT_ADMIN' | 'SUPERVISOR' | 'CONTROLLER' | 'TECHNICIAN';
  readonly permissions: readonly string[];
}

/**
 * Droits de tout compte authentifié AVANT ce lot.
 *
 * Ce ne sont pas des droits choisis : ce sont les 76 routes qui ne portaient
 * aucun `@Roles`. `SUPERVISOR`, `CONTROLLER` et `TECHNICIAN` avaient donc
 * exactement les mêmes droits serveur — ils ne différaient que par le menu et
 * par la portée des données.
 *
 * QUATRE d'entre elles sont douteuses et signalées comme telles dans
 * l'interface (`CONTESTED`) : elles sont ouvertes par OMISSION, pas par choix.
 * Elles sont conservées ici pour que la bascule ne change aucun droit — et
 * décochables en un clic dans la page Rôles.
 */
const AUTHENTICATED_BASELINE: readonly string[] = [
  'zone:read',
  'machine:read',
  'machine:sleep',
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
  // Repondre est le geste du TERRAIN : c'est le technicien devant la machine
  // qui sait si la panne etait reelle, et lui seul. Ces deux permissions sont
  // donc dans le socle commun, pas reservees a un profil d'encadrement.
  'validation:read',
  'validation:answer',
  'escalation:read',
  'escalation:trigger',
  'plannedstop:read',
  'knowledge:read',
  'knowledge:create',
  'knowledge:update',
  'knowledge:validate',
  'user:read',
  'analytics:read',
  // `systemhealth:read` n'est PAS dans le socle : la page Santé Système était
  // gardée par un mot de passe codé en dur côté navigateur (EXCUBIA-36). Le
  // garde est désormais cette permission, de portée PLATEFORME : seul le
  // SUPER_ADMIN la détient, aucun rôle de société ne peut la recevoir.
  'upload:create',
  // ---- contestées : ouvertes par omission d'un `@Roles`, pas par décision --
  'escalation:manage',
  'plannedstop:create',
  'plannedstop:delete',
  'knowledge:delete',
];

/**
 * Permissions ouvertes à tous par OMISSION avant ce lot.
 *
 * L'interface les marque « ⚠️ ouverte par défaut historique » pour que les
 * décocher soit un geste éclairé plutôt qu'une découverte.
 */
export const CONTESTED_PERMISSIONS: readonly string[] = [
  'escalation:manage',
  'plannedstop:create',
  'plannedstop:delete',
  'knowledge:delete',
];

/** Ce que la gestion des rôles ajoute — sans équivalent avant ce lot. */
const RBAC_ADMIN: readonly string[] = ['role:read', 'role:manage', 'role:assign', 'auditlog:read'];

export const SYSTEM_ROLES: readonly SystemRoleDef[] = [
  {
    slug: 'super_admin',
    name: 'Super Admin',
    description: 'Propriétaire de la plateforme. Voit et administre toutes les sociétés.',
    scopeKind: 'PLATFORM',
    legacyEnum: 'SUPER_ADMIN',
    permissions: PERMISSION_KEYS,
  },
  {
    slug: 'client_admin',
    name: 'Admin usine',
    description: 'Administre sa société : machines, zones, boîtiers, personnel et réglages.',
    scopeKind: 'COMPANY',
    legacyEnum: 'CLIENT_ADMIN',
    permissions: [...COMPANY_PERMISSIONS],
  },
  {
    slug: 'supervisor',
    name: 'Superviseur',
    description: 'Suit la production et les interventions de sa société.',
    scopeKind: 'COMPANY',
    legacyEnum: 'SUPERVISOR',
    permissions: AUTHENTICATED_BASELINE,
  },
  {
    slug: 'controller',
    name: 'Contrôleur',
    description: 'Suit la production et les interventions de sa société.',
    scopeKind: 'COMPANY',
    legacyEnum: 'CONTROLLER',
    permissions: AUTHENTICATED_BASELINE,
  },
  {
    slug: 'technician',
    name: 'Technicien',
    description: 'Intervient sur les machines qui lui sont assignées.',
    scopeKind: 'ASSIGNED_ONLY',
    legacyEnum: 'TECHNICIAN',
    permissions: AUTHENTICATED_BASELINE,
  },
] as const;

export const SYSTEM_ROLE_SLUGS = new Set(SYSTEM_ROLES.map((r) => r.slug));
export const SUPER_ADMIN_SLUG = 'super_admin';

/**
 * `User.role` dérivé d'un rôle. L'enum ne décide plus d'aucune autorisation ;
 * il reste l'ancre d'isolation que TenantPrisma et la passerelle socket lisent.
 */
export const legacyEnumFor = (
  scopeKind: DataScope,
  slug?: string,
): SystemRoleDef['legacyEnum'] => {
  const system = SYSTEM_ROLES.find((r) => r.slug === slug);
  if (system) return system.legacyEnum;
  if (scopeKind === 'PLATFORM') return 'SUPER_ADMIN';
  if (scopeKind === 'ASSIGNED_ONLY') return 'TECHNICIAN';
  // Un rôle personnalisé de société est traité comme SUPERVISOR côté
  // isolation : même portée qu'un CLIENT_ADMIN (sa société entière), sans en
  // porter le nom.
  return 'SUPERVISOR';
};

/** Vérifie qu'aucun rôle système ne référence une clé absente du catalogue. */
export const assertCatalogueConsistent = (): void => {
  for (const role of SYSTEM_ROLES) {
    const unknown = role.permissions.filter((k) => !KEY_SET.has(k));
    if (unknown.length) {
      throw new Error(
        `Rôle système ${role.slug} référence des permissions inconnues : ${unknown.join(', ')}`,
      );
    }
    if (role.scopeKind !== 'PLATFORM' && role.permissions.some(isPlatformPermission)) {
      throw new Error(`Rôle système ${role.slug} porte une permission plateforme`);
    }
  }
};
