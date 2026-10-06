import type { AccessRoleDto, PermissionCatalogueDto, RoleBodyDto } from './role.dto';
import type {
  AccessRole,
  CreateRoleCommand,
  PermissionCatalogue,
  PermissionDef,
  PermissionGroup,
  RoleScopeKind,
  SaveRoleCommand,
} from './role.model';

const SCOPES: readonly RoleScopeKind[] = ['PLATFORM', 'COMPANY', 'ASSIGNED_ONLY'];

export const toAccessRole = (dto: AccessRoleDto): AccessRole => ({
  id: dto.id,
  slug: dto.slug,
  name: dto.name,
  description: dto.description?.trim() || null,
  companyId: dto.companyId,
  isSystem: dto.isSystem,
  customized: dto.customized ?? false,
  // Portee inconnue (serveur plus recent) : on retombe sur la plus etroite
  // des portees larges plutot que d'afficher une valeur brute.
  scopeKind: SCOPES.includes(dto.scopeKind as RoleScopeKind) ? (dto.scopeKind as RoleScopeKind) : 'COMPANY',
  permissions: [...dto.permissions],
  userCount: dto.userCount ?? 0,
});

/** Libelle de ressource sans l'emoji de tete que le serveur y met. */
const stripEmoji = (label: string): string => label.replace(/^[^\p{L}\p{N}]+/u, '').trim() || label;

/**
 * Catalogue groupe par ressource, dans l'ordre serveur : la matrice se lit
 * par domaine metier, pas par cle `ressource:action`.
 */
export const toPermissionCatalogue = (dto: PermissionCatalogueDto): PermissionCatalogue => {
  const groups: { resource: string; label: string; items: PermissionDef[] }[] = [];
  const byKey = new Map<string, PermissionDef>();
  const resourceLabels: Record<string, string> = {};

  for (const raw of dto.permissions) {
    const def: PermissionDef = {
      key: raw.key,
      resource: raw.resource,
      label: raw.label,
      scope: raw.scope === 'platform' ? 'platform' : 'company',
      contested: raw.contested ?? false,
    };
    byKey.set(def.key, def);
    let group = groups.find((g) => g.resource === def.resource);
    if (!group) {
      const label = stripEmoji(dto.resources[def.resource] ?? def.resource);
      resourceLabels[def.resource] = label;
      group = { resource: def.resource, label, items: [] };
      groups.push(group);
    }
    group.items.push(def);
  }

  return { groups: groups as readonly PermissionGroup[], byKey, resourceLabels };
};

export const toRoleBody = (command: SaveRoleCommand | CreateRoleCommand): RoleBodyDto => {
  const body: RoleBodyDto = {
    name: command.name.trim(),
    description: command.description.trim() || null,
    scopeKind: command.scopeKind,
    permissions: [...new Set(command.permissions)],
  };
  return 'companyId' in command && command.companyId ? { ...body, companyId: command.companyId } : body;
};
