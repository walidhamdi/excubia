import { SetMetadata } from '@nestjs/common';
import type { Role } from '@prisma/client';

export const ROLES_KEY = 'excubia:roles';

/**
 * Restricts a route to the listed roles. A route with no @Roles() is reachable
 * by any authenticated user (JwtAuthGuard still applies).
 *
 * SUPER_ADMIN is NOT granted an implicit bypass: it must be listed explicitly
 * wherever it is allowed. A blanket bypass would let it hit company-scoped
 * write endpoints with a null companyId and create orphan rows.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
