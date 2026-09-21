import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { viaMachineScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';

@Injectable()
export class EventsService {
  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

  async create(data: {
    machineId: string;
    sensorType: string;
    state: string;
    priority?: number;
    imageUrl?: string;
    data: any;
  }) {
    return this.prisma.event.create({
      data: {
        machineId: data.machineId,
        sensorType: data.sensorType as any,
        state: data.state,
        priority: data.priority || 0,
        imageUrl: data.imageUrl,
        data: data.data,
      },
      include: { machine: true },
    });
  }

  async findAll(filters?: {
    machineId?: string;
    sensorType?: string;
    state?: string;
    from?: string;
    to?: string;
    limit?: number;
  }, user?: AuthUser, companyId?: string) {
    // Un evenement appartient a une machine, donc a une societe : le selecteur
    // le filtre par cette relation.
    const where: any = { ...viaMachineScope(user, companyId) };
    if (filters?.machineId) where.machineId = filters.machineId;
    if (filters?.sensorType) where.sensorType = filters.sensorType;
    if (filters?.state) where.state = filters.state;
    if (filters?.from || filters?.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = new Date(filters.from);
      if (filters.to) where.createdAt.lte = new Date(filters.to);
    }

    return this.prisma.event.findMany({
      where,
      include: { machine: true },
      orderBy: { createdAt: 'desc' },
      take: filters?.limit || 100,
    });
  }

  async findOne(id: string) {
    return this.prisma.event.findUnique({
      where: { id },
      include: { machine: true, ticket: true },
    });
  }

  async getLatestByMachine(machineId: string) {
    return this.prisma.event.findMany({
      where: { machineId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  }

  async getLatestBySensor(machineId: string, sensorType: string) {
    return this.prisma.event.findFirst({
      where: { machineId, sensorType: sensorType as any },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getStats(machineId: string, sensorType: string, hours: number = 24) {
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    const events = await this.prisma.event.findMany({
      where: {
        machineId,
        sensorType: sensorType as any,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      total: events.length,
      period: `${hours}h`,
      states: events.reduce((acc: any, e) => {
        acc[e.state] = (acc[e.state] || 0) + 1;
        return acc;
      }, {}),
      events,
    };
  }
}