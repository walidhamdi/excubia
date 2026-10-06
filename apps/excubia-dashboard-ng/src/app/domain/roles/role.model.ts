/** Portee des DONNEES d'un role ; les permissions disent quelles ACTIONS. */
export type RoleScopeKind = 'PLATFORM' | 'COMPANY' | 'ASSIGNED_ONLY';

/** Portees qu'un role personnalise peut recevoir : `PLATFORM` est refuse par le serveur. */
export type CustomRoleScope = Exclude<RoleScopeKind, 'PLATFORM'>;

export const ROLE_SCOPE_LABELS: Readonly<Record<RoleScopeKind, string>> = {
  PLATFORM: 'Toutes les sociétés',
  COMPANY: 'Toute sa société',
  ASSIGNED_ONLY: 'Ses machines assignées',
};

/** Slug du role systeme verrouille : il detient toujours tout le catalogue. */
export const SUPER_ADMIN_ROLE_SLUG = 'super_admin';

export interface AccessRole {
  readonly id: string;
  /** Cle stable des roles systeme (`supervisor`, …). */
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly companyId: string | null;
  /**
   * Defini par le code, commun a toutes les societes. Seul un SUPER_ADMIN en
   * modifie les permissions (jamais celles de Super Admin) ; nom et portee
   * restent ceux du code.
   */
  readonly isSystem: boolean;
  /** Role systeme dont les permissions different de celles du code. */
  readonly customized: boolean;
  readonly scopeKind: RoleScopeKind;
  readonly permissions: readonly string[];
  readonly userCount: number;
}

export interface PermissionDef {
  readonly key: string;
  readonly resource: string;
  readonly label: string;
  /** `platform` : jamais attribuable a un role de societe. */
  readonly scope: 'platform' | 'company';
  /** Ouverte a tous avant l'introduction du RBAC. */
  readonly contested: boolean;
}

export interface PermissionGroup {
  readonly resource: string;
  readonly label: string;
  readonly items: readonly PermissionDef[];
}

export interface PermissionCatalogue {
  /** Groupes par ressource, dans l'ordre du catalogue serveur. */
  readonly groups: readonly PermissionGroup[];
  readonly byKey: ReadonlyMap<string, PermissionDef>;
  readonly resourceLabels: Readonly<Record<string, string>>;
}

export interface SaveRoleCommand {
  readonly name: string;
  readonly description: string;
  readonly scopeKind: CustomRoleScope;
  readonly permissions: readonly string[];
}

export interface CreateRoleCommand extends SaveRoleCommand {
  /** Exige du SUPER_ADMIN, ignore pour les autres roles. */
  readonly companyId: string | null;
}
