import type { AccessRole } from '@prisma/client';
import {
  SUPER_ADMIN_SLUG,
  SYSTEM_ROLES,
  isPlatformPermission,
} from './permissions.catalog';

/**
 * Le strict necessaire d'un client Prisma : brut, de transaction ou etendu
 * (TenantPrisma) — leurs types ne sont pas assignables entre eux, d'ou ce
 * type structurel. Le seed et le serveur partagent ce module.
 */
type Row = Pick<AccessRole, 'id' | 'slug' | 'customized' | 'permissions'>;
type Db = {
  accessRole: {
    findMany(args: object): PromiseLike<Row[]>;
    findFirst(args: object): PromiseLike<Row | null>;
    create(args: object): PromiseLike<unknown>;
    update(args: object): PromiseLike<unknown>;
  };
};

/** Les roles de base qu'une societe recoit : tous les systemes sauf Super Admin. */
export const COMPANY_SYSTEM_ROLES = SYSTEM_ROLES.filter((r) => r.slug !== SUPER_ADMIN_SLUG);

/**
 * Donne a une societe SA copie de chaque role de base.
 *
 * Chaque societe possede ses propres lignes (meme slug, `companyId` = la
 * societe) : modifier « Superviseur » chez A ne touche jamais B. Le code reste
 * la reference : nom et portee sont resynchronises ; permissions et
 * description aussi, sauf si la societe les a personnalisees (`customized`).
 */
export async function ensureCompanySystemRoles(db: Db, companyId: string): Promise<void> {
  const existing = new Map(
    (
      await db.accessRole.findMany({
        where: { companyId, isSystem: true },
        select: { id: true, slug: true, customized: true, permissions: true },
      })
    ).map((r) => [r.slug, r]),
  );
  for (const def of COMPANY_SYSTEM_ROLES) {
    const row = existing.get(def.slug);
    if (!row) {
      await db.accessRole.create({
        data: {
          slug: def.slug,
          name: def.name,
          description: def.description,
          companyId,
          isSystem: true,
          scopeKind: def.scopeKind,
          permissions: [...def.permissions],
        },
      });
      continue;
    }
    await db.accessRole.update({
      where: { id: row.id },
      data: {
        name: def.name,
        ...(row.customized ? {} : { description: def.description }),
        scopeKind: def.scopeKind,
        // Une cle passee en portee PLATEFORME quitte aussi un role
        // personnalise : sinon il la garderait indefiniment.
        permissions: row.customized
          ? row.permissions.filter((k) => !isPlatformPermission(k))
          : [...def.permissions],
      },
    });
  }
}

/** Le role de base `slug` de la societe (ou Super Admin, global, si `companyId` est null). */
export function findCompanySystemRole(
  db: Db,
  companyId: string | null,
  slug: string,
): PromiseLike<Row | null> {
  return db.accessRole.findFirst({
    where: { companyId, slug, isSystem: true },
    select: { id: true, slug: true, customized: true, permissions: true },
  });
}
