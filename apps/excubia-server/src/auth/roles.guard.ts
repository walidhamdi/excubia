import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import { IS_PUBLIC_KEY } from './public.decorator';
import { ROLES_KEY } from './roles.decorator';
import type { AuthenticatedRequest } from './auth-user';

/**
 * Global authorization guard. Runs after JwtAuthGuard, so `request.user` is
 * already populated on every non-public route.
 *
 * A route with no @Roles() is reachable by any authenticated user — role
 * restrictions are opt-in, tenant isolation is not (that one is enforced
 * unconditionally by TenantPrisma).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    if (context.getType() !== 'http') return true;

    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) throw new UnauthorizedException('Token manquant');

    if (!required.includes(user.role)) {
      throw new ForbiddenException(
        `Role ${user.role} non autorise sur cette ressource`,
      );
    }
    return true;
  }
}
