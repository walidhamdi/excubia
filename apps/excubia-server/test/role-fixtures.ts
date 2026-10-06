import type { PrismaClient } from '@prisma/client';
import { ensureCompanySystemRoles, findCompanySystemRole } from '../src/rbac/company-roles';

/**
 * Id du role de base `slug` DE LA SOCIETE `companyId` (global si null, pour
 * super_admin). Chaque societe a sa copie : une societe creee directement en
 * base par un test n'en a pas encore, on la lui donne ici.
 */
export const systemRoleId = async (
  prisma: PrismaClient,
  companyId: string | null,
  slug: string,
): Promise<string> => {
  if (companyId) await ensureCompanySystemRoles(prisma, companyId);
  const role = await findCompanySystemRole(prisma, companyId, slug);
  if (!role) throw new Error(`role de base ${slug} introuvable (societe ${companyId})`);
  return role.id;
};
