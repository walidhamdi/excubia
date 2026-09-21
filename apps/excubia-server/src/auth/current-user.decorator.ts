import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, AuthUser } from './auth-user';

/**
 * Injects the principal that JwtAuthGuard put on the request.
 *
 * Undefined only on @Public() routes; on every guarded route the guard has
 * already rejected the request if there were no valid user.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);
