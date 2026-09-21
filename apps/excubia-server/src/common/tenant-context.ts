import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@prisma/client';

/**
 * The tenant a request runs on behalf of. Populated once per HTTP request by
 * TenantContextInterceptor from the principal JwtAuthGuard authenticated, and
 * read by TenantPrisma to scope every query.
 */
export interface TenantContext {
  userId: string;
  role: Role;
  /** null only for SUPER_ADMIN, which is not bound to any company. */
  companyId: string | null;
}

const storage = new AsyncLocalStorage<TenantContext>();

/**
 * Runs `fn` with `context` visible to everything it awaits.
 *
 * AsyncLocalStorage rather than passing the context down through every service
 * signature: isolation that has to be threaded by hand is isolation someone
 * eventually forgets to thread.
 */
export const runWithTenantContext = <T>(
  context: TenantContext,
  fn: () => T,
): T => storage.run(context, fn);

/**
 * The current tenant, or undefined when running outside an authenticated HTTP
 * request — the MQTT gateway, the wake/heartbeat crons and `prisma db seed`
 * all legitimately operate across every company. Those paths deliberately use
 * the raw PrismaService, so an undefined context here means "system code", not
 * "unauthenticated user": JwtAuthGuard has already rejected the latter.
 */
export const getTenantContext = (): TenantContext | undefined =>
  storage.getStore();
