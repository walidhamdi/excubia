import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from './auth-user';

/**
 * Resolves which company a write belongs to.
 *
 * SUPER_ADMIN has no company of its own, so when it acts on a tenant's behalf
 * it must name the target explicitly — that is what the dashboard's company
 * selector supplies. Every other role is pinned to its own company and the
 * request body cannot move it.
 *
 * A tenant-bound caller naming a *different* company is rejected rather than
 * silently corrected: a request that asks for something it is not allowed to
 * have should fail loudly, not succeed with different semantics.
 */
export const resolveTargetCompany = (user: AuthUser, explicit?: string | null): string => {
  if (user.role === 'SUPER_ADMIN') {
    if (!explicit) {
      throw new BadRequestException('companyId requis : un SUPER_ADMIN doit designer la societe cible');
    }
    return explicit;
  }
  if (!user.companyId) {
    throw new ForbiddenException('Compte sans societe rattachee');
  }
  if (explicit && explicit !== user.companyId) {
    throw new ForbiddenException('Action hors de votre societe');
  }
  return user.companyId;
};

/**
 * Resolves the optional company filter for a read.
 *
 * Only meaningful for SUPER_ADMIN, whose queries are unscoped: without a filter
 * it sees every company, with one it sees the selected company. For everybody
 * else TenantPrisma already applies the filter, so this returns undefined and
 * a mismatched `companyId` in the query string is refused rather than ignored.
 */
export const resolveCompanyFilter = (
  user: AuthUser,
  explicit?: string,
): { companyId: string } | Record<string, never> => {
  if (user.role === 'SUPER_ADMIN') {
    return explicit ? { companyId: explicit } : {};
  }
  if (explicit && explicit !== user.companyId) {
    throw new ForbiddenException('Action hors de votre societe');
  }
  return {};
};
