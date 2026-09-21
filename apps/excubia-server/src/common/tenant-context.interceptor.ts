import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, Subscription } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/auth-user';
import { runWithTenantContext } from './tenant-context';

/**
 * Opens the tenant context for the duration of each authenticated HTTP request.
 *
 * Nest runs guards before interceptors, so `request.user` is already set by
 * JwtAuthGuard here. Public routes (login, health, machine enrollment) carry no
 * principal and therefore open no context — they must not read tenant data
 * through TenantPrisma.
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) return next.handle();

    const tenant = {
      userId: user.id,
      role: user.role,
      companyId: user.companyId,
    };

    // Nest builds the route handler with `defer()`: the handler does not run
    // when `next.handle()` is called, it runs when the returned observable is
    // SUBSCRIBED. Wrapping only the handle() call would therefore close the
    // AsyncLocalStorage scope before the handler ever executes. Subscribing
    // from inside the scope is what makes the context visible to the handler
    // and to everything it awaits.
    return new Observable((subscriber) => {
      let inner: Subscription | undefined;
      runWithTenantContext(tenant, () => {
        inner = next.handle().subscribe(subscriber);
      });
      return () => inner?.unsubscribe();
    });
  }
}
