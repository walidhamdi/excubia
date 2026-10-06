/** `GET /roles` */
export interface AccessRoleDto {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly companyId: string | null;
  readonly isSystem: boolean;
  readonly scopeKind: string;
  readonly permissions: readonly string[];
  readonly customized?: boolean;
  readonly userCount: number;
}

/** `GET /roles/catalogue` */
export interface PermissionDefDto {
  readonly key: string;
  readonly resource: string;
  readonly label: string;
  readonly scope: 'platform' | 'company';
  readonly contested?: boolean;
}

export interface PermissionCatalogueDto {
  readonly resources: Readonly<Record<string, string>>;
  readonly permissions: readonly PermissionDefDto[];
}

/** Corps de `POST /roles` / `PUT /roles/:id` — `companyId` a la creation seulement. */
export interface RoleBodyDto {
  readonly name: string;
  readonly description: string | null;
  readonly scopeKind: 'COMPANY' | 'ASSIGNED_ONLY';
  readonly permissions: readonly string[];
  readonly companyId?: string;
}
