import type { Request } from 'express';
import type { Role } from '@prisma/client';

/**
 * The authenticated principal, as reloaded from the database by JwtAuthGuard on
 * every request. Deliberately minimal: it carries exactly what access control
 * needs, so no endpoint is tempted to trust a richer, staler token payload.
 *
 * Invariant enforced by JwtAuthGuard: `companyId` is null if and only if the
 * role is SUPER_ADMIN. Every other role is bound to exactly one company.
 */
export interface AuthUser {
  id: string;
  /**
   * Ancre d'ISOLATION, plus d'autorisation.
   *
   * Depuis RBAC v2 aucune route ne raisonne par nom de role : les guards
   * lisent `permissions`. Cet enum reste ce que TenantPrisma, les rooms de la
   * passerelle temps reel et le narrowing technicien consultent pour decider
   * QUELLES DONNEES sont visibles — une question distincte de QUELLES ACTIONS
   * sont permises. Sa valeur est derivee du role attribue.
   */
  role: Role;
  companyId: string | null;
  isActive: boolean;
  /**
   * Permissions effectives, RELUES EN BASE a chaque requete — jamais lues dans
   * le jeton. Modifier un role prend donc effet a la requete suivante de ses
   * porteurs, sans reconnexion.
   */
  permissions: string[];
  /** Role porteur, pour l'affichage et l'anti-escalade. */
  roleId: string | null;
  roleName: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

/** Shape of the signed JWT payload. */
export interface JwtPayload {
  id: string;
  role: Role;
  companyId: string | null;
}
