import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { createTenantPrisma, TENANT_PRISMA } from './tenant-prisma';

/**
 * Two clients, deliberately distinct:
 *
 *   PrismaService  — raw, sees every company. For code running OUTSIDE an HTTP
 *                    request that legitimately spans tenants: the MQTT gateway,
 *                    the wake / heartbeat crons, authentication (login must
 *                    find a user before knowing their tenant) and machine
 *                    enrollment (authenticated by a company token, not by a
 *                    session).
 *
 *   TENANT_PRISMA  — the same connection wrapped in the tenant-scope
 *                    extension. Everything reachable from an HTTP controller
 *                    uses this one.
 *
 * They share one connection pool: $extends wraps the base instance rather than
 * opening a second client.
 */
@Global()
@Module({
  providers: [
    PrismaService,
    {
      provide: TENANT_PRISMA,
      useFactory: (base: PrismaService) => createTenantPrisma(base),
      inject: [PrismaService],
    },
  ],
  exports: [PrismaService, TENANT_PRISMA],
})
export class PrismaModule {}
