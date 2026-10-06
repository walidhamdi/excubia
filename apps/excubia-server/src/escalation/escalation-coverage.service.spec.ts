import { ForbiddenException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import type { PrismaService } from '../prisma/prisma.service';
import { EscalationCoverageService } from './escalation-coverage.service';

const userOf = (role: Role, companyId: string | null): AuthUser =>
  ({ id: 'u', role, companyId, isActive: true, permissions: [], roleId: null, roleName: null }) as AuthUser;

/**
 * Ce service lit avec le client BRUT : le cloisonnement societe repose
 * entierement sur le `where` qu'il construit. On verifie donc ce `where`.
 */
describe('EscalationCoverageService — cloisonnement societe', () => {
  let machineFindMany: jest.Mock;
  let ruleFindMany: jest.Mock;
  let service: EscalationCoverageService;

  beforeEach(() => {
    machineFindMany = jest.fn().mockResolvedValue([]);
    ruleFindMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      machine: { findMany: machineFindMany },
      escalationRule: { findMany: ruleFindMany },
    } as unknown as PrismaService;
    service = new EscalationCoverageService(prisma);
  });

  it('borne un CLIENT_ADMIN a sa propre societe, machines ET regles', async () => {
    await service.report(userOf('CLIENT_ADMIN', 'c1'));
    expect(machineFindMany.mock.calls[0][0].where).toEqual({ companyId: 'c1' });
    expect(ruleFindMany.mock.calls[0][0].where).toEqual({ isActive: true, companyId: 'c1' });
  });

  it('borne aussi un TECHNICIAN a sa societe', async () => {
    await service.report(userOf('TECHNICIAN', 'c2'));
    expect(machineFindMany.mock.calls[0][0].where).toEqual({ companyId: 'c2' });
  });

  it('refuse a un role tenant de viser une autre societe', async () => {
    await expect(service.report(userOf('CLIENT_ADMIN', 'c1'), 'c2')).rejects.toThrow(ForbiddenException);
    expect(machineFindMany).not.toHaveBeenCalled();
  });

  it('refuse un compte tenant sans societe plutot que de tout montrer', async () => {
    await expect(service.report(userOf('CLIENT_ADMIN', null))).rejects.toThrow(ForbiddenException);
    expect(machineFindMany).not.toHaveBeenCalled();
  });

  it('SUPER_ADMIN : tout le parc sans selection, la societe choisie sinon', async () => {
    await service.report(userOf('SUPER_ADMIN', null));
    expect(machineFindMany.mock.calls[0][0].where).toEqual({});
    await service.report(userOf('SUPER_ADMIN', null), 'c3');
    expect(machineFindMany.mock.calls[1][0].where).toEqual({ companyId: 'c3' });
  });
});
