import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { viaMachineScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';

/** Plafond des lignes brutes de `getStats`, le meme que `GET /events`. */
const MAX_STATS_EVENTS = 500;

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

  /**
   * Compte des releves d'un capteur sur une fenetre, par etat.
   *
   * L'agregat est fait EN BASE (`groupBy`). Avant, toutes les lignes de la
   * fenetre remontaient avec leur JSON — ~43 000 pour 24 h a une trame toutes
   * les 2 s — pour etre comptees en JavaScript.
   *
   * `events` (les lignes brutes) n'est plus rendu que sur demande
   * (`includeEvents`), et borne comme `GET /events` : aucun client du depot ne
   * le lisait, et c'etait tout le poids de la reponse.
   */
  async getStats(
    machineId: string,
    sensorType: string,
    hours: number = 24,
    includeEvents = false,
  ) {
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    const where = {
      machineId,
      sensorType: sensorType as any,
      createdAt: { gte: since },
    };

    const [byState, events] = await Promise.all([
      this.prisma.event.groupBy({ by: ['state'], where, _count: { _all: true } }),
      includeEvents
        ? this.prisma.event.findMany({
            where,
            // Les PLUS RECENTS quand la fenetre deborde, rendus du plus
            // ancien au plus recent comme avant.
            orderBy: { createdAt: 'desc' },
            take: MAX_STATS_EVENTS,
          }).then((rows) => rows.reverse())
        : Promise.resolve(undefined),
    ]);

    const states: Record<string, number> = {};
    let total = 0;
    for (const row of byState) {
      states[row.state] = row._count._all;
      total += row._count._all;
    }

    return {
      total,
      period: `${hours}h`,
      states,
      ...(events ? { events } : {}),
    };
  }
}