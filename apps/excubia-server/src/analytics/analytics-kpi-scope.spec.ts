import { ForbiddenException } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import type { AuthUser } from '../auth/auth-user';
import { passThroughCache } from '../cache/cache.testing';

/**
 * Les comptages d'evenements des KPI passent par `$queryRaw`, qui CONTOURNE
 * l'extension de cloisonnement tenant. Ces tests verrouillent l'injection
 * explicite de la societe : sans elle, un admin client recevait les
 * evenements de toutes les societes (regression constatee a l'ecriture).
 */
describe('AnalyticsService.getKpis — cloisonnement de la requete brute', () => {
  /** Valeurs liees a la requete, fragments `Prisma.sql` imbriques compris. */
  const rawValues = (call: unknown[]): unknown[] =>
    (call.slice(1) as unknown[]).flatMap((value) =>
      value !== null && typeof value === 'object' && Array.isArray((value as { values?: unknown }).values)
        ? (value as { values: unknown[] }).values
        : [value],
    );

  const setup = () => {
    const prisma = {
      repairOrder: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([{ day: '2026-09-29', sensorType: 'CURRENT', count: BigInt(3) }]),
    };
    return { prisma, service: new AnalyticsService(prisma as never, passThroughCache) };
  };

  const clientAdmin = { id: 'u1', role: 'CLIENT_ADMIN', companyId: 'company-a' } as AuthUser;
  const superAdmin = { id: 'u0', role: 'SUPER_ADMIN', companyId: null } as AuthUser;

  it("impose la societe de l'utilisateur a un role non SUPER_ADMIN", async () => {
    const { prisma, service } = setup();
    const result = await service.getKpis({}, clientAdmin);
    expect(rawValues(prisma.$queryRaw.mock.calls[0])).toContain('company-a');
    expect(result.summary.totalAlerts).toBe(3);
  });

  it('refuse a un role non SUPER_ADMIN de viser une autre societe', async () => {
    const { service } = setup();
    await expect(service.getKpis({}, clientAdmin, 'company-b')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('laisse un SUPER_ADMIN lire toutes les societes, ou celle choisie', async () => {
    const { prisma, service } = setup();
    await service.getKpis({}, superAdmin);
    expect(rawValues(prisma.$queryRaw.mock.calls[0])).not.toContain('company-b');
    await service.getKpis({}, superAdmin, 'company-b');
    expect(rawValues(prisma.$queryRaw.mock.calls[1])).toContain('company-b');
  });
});
