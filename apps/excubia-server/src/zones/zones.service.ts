import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { resolveCompanyFilter, resolveTargetCompany } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';

/**
 * Zone CRUD. Every query goes through TenantPrisma, so `companyId` is applied
 * by the extension for tenant-bound callers — this service never mentions it
 * for them, and cannot forget to.
 *
 * SUPER_ADMIN is the exception: it bypasses the extension, so its reads take
 * an explicit company filter (the dashboard's selector) and its writes take an
 * explicit target company.
 */
@Injectable()
export class ZonesService {
  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

  findAll(user: AuthUser, companyId?: string) {
    return this.prisma.zone.findMany({
      where: resolveCompanyFilter(user, companyId),
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { machines: true } },
        company: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async findOne(id: string) {
    const zone = await this.prisma.zone.findUnique({
      where: { id },
      include: { machines: { select: { id: true, name: true, status: true } } },
    });
    // Out-of-tenant ids land here too: the extension filtered the row out, so
    // from this caller's point of view it does not exist.
    if (!zone) throw new NotFoundException('Zone introuvable');
    return zone;
  }

  async create(data: { name: string; companyId?: string }, user: AuthUser) {
    const name = data?.name?.trim();
    if (!name) throw new BadRequestException('Nom de zone requis');
    // Explicit rather than relying on TenantPrisma to stamp it: SUPER_ADMIN
    // bypasses the extension, so it has to name its target company.
    const companyId = resolveTargetCompany(user, data.companyId);
    return this.prisma.zone.create({ data: { name, companyId } });
  }

  async update(id: string, data: { name?: string }) {
    const zone = await this.findOne(id);
    const name = data?.name?.trim();
    if (!name) throw new BadRequestException('Nom de zone requis');

    // Machine.zone (text) is what escalation rules and analytics still match
    // on, so renaming a zone has to carry the label over to its machines or
    // the two silently drift apart.
    const [updated] = await this.prisma.$transaction([
      this.prisma.zone.update({ where: { id }, data: { name } }),
      this.prisma.machine.updateMany({
        where: { zoneId: zone.id },
        data: { zone: name },
      }),
    ]);
    return updated;
  }

  async remove(id: string) {
    const zone = await this.findOne(id);
    if (zone.machines.length > 0) {
      // Deleting would null out Machine.zoneId while leaving Machine.zone
      // pointing at a label that no longer exists — refuse rather than create
      // that inconsistency silently.
      throw new ConflictException(
        `Zone utilisee par ${zone.machines.length} machine(s) — desassignez-les d'abord`,
      );
    }
    return this.prisma.zone.delete({ where: { id } });
  }
}
