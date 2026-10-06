import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { companyIdScope, machineCriteria } from '../auth/company-read-scope';
import { resolveCompanyFilter } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import { CacheService } from '../cache/cache.service';
import { bucketTime, cacheKey, readScopeKey } from '../cache/cache-key';

interface KpiFilters {
  from?: string;
  to?: string;
  zone?: string;
  machineId?: string;
  userId?: string;
  priority?: string;
}

/**
 * Durees de cache. Ces ecrans sont des TABLEAUX DE BORD, pas la source de
 * verite : un chiffre vieux de quelques secondes y est acceptable, et aucune
 * ecriture ne les invalide — le TTL suffit.
 *
 * `health` est interroge toutes les 10 s par chaque onglet ouvert des deux
 * dashboards, avec un `count` sur toute la table Event : c'est le premier
 * poste de charge evitable du serveur.
 */
const HEALTH_TTL_SEC = 10;
const KPIS_TTL_SEC = 60;

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private readonly cache: CacheService,
  ) {}

  async getSystemHealth(user?: AuthUser, companyId?: string) {
    // Seul le bloc BASE est mis en cache : uptime et memoire decrivent CE
    // processus, et un replica ne doit pas afficher ceux d'un autre.
    const stored = await this.cache.wrap(
      cacheKey('analytics:health', readScopeKey(user, companyId)),
      HEALTH_TTL_SEC,
      () => this.loadSystemHealth(user, companyId),
    );
    return {
      server: {
        uptime: process.uptime(),
        nodeVersion: process.version,
        memoryUsage: process.memoryUsage(),
        platform: process.platform,
      },
      ...stored,
    };
  }

  private async loadSystemHealth(user?: AuthUser, companyId?: string) {
    // Scope societe : direct pour machines et comptes, par la relation machine
    // pour les evenements et les ordres, qui n'ont pas de societe a eux.
    const own = companyIdScope(user, companyId);
    const viaMachine = machineCriteria(user, companyId);
    const byMachine = Object.keys(viaMachine).length ? { machine: viaMachine } : {};

    // L'IP appartient desormais au boitier : on la lit via le Jetson lie.
    const machines = await this.prisma.machine.findMany({
      where: own,
      include: { jetson: { select: { matricule: true, lastKnownIp: true, lastHeartbeatAt: true } } },
    });
    // Independants : en parallele plutot qu'a la file.
    const [totalEvents, totalTickets, openTickets, users] = await Promise.all([
      this.prisma.event.count({ where: byMachine }),
      this.prisma.repairOrder.count({ where: byMachine }),
      this.prisma.repairOrder.count({
        where: { status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] }, ...byMachine },
      }),
      this.prisma.user.count({ where: own }),
    ]);

    // Une machine « equipee » est une machine a laquelle un boitier est LIE.
    // L'IP et le matricule decrivent ce boitier, plus l'equipement.
    const jetsons = machines
      .filter(m => m.jetson)
      .map(m => ({
        machineId: m.id,
        machineName: m.name,
        matricule: m.jetson!.matricule,
        zone: m.zone,
        ip: m.jetson!.lastKnownIp,
        sensors: (m.config as any)?.sensors || [],
        registeredAt: (m.config as any)?.registeredAt,
        status: m.status,
        lastHealthUpdate: (m.config as any)?.lastHealth || null,
      }));

    const machinesWithoutJetson = machines.filter(m => !m.jetson);

    return {
      database: {
        totalMachines: machines.length,
        totalEvents,
        totalTickets,
        openTickets,
        totalUsers: users,
      },
      jetsons,
      machinesWithoutJetson: machinesWithoutJetson.map(m => ({ id: m.id, name: m.name, zone: m.zone })),
    };
  }
  async getKpis(filters: KpiFilters, user?: AuthUser, companyId?: string) {
    return this.cache.wrap(
      cacheKey('analytics:kpis', readScopeKey(user, companyId), {
        ...filters,
        from: bucketTime(filters.from, KPIS_TTL_SEC),
        to: bucketTime(filters.to, KPIS_TTL_SEC),
      }),
      KPIS_TTL_SEC,
      () => this.loadKpis(filters, user, companyId),
    );
  }

  private async loadKpis(filters: KpiFilters, user?: AuthUser, companyId?: string) {
    // TOUT ce que renvoie cette methode derive de `tickets` et `events` :
    // KPIs, graphes, table machines, table techniciens. Scoper ces deux
    // requetes scope donc l'ensemble — il n'y a pas d'agregat a borner
    // separement, et rien qui puisse etre oublie plus bas.
    const company = machineCriteria(user, companyId);
    const where: any = {};
    const machineWhere: any = {};

    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = new Date(filters.from);
      if (filters.to) where.createdAt.lte = new Date(filters.to);
    }
    if (filters.machineId) where.machineId = filters.machineId;
    if (filters.userId) where.userId = filters.userId;
    if (filters.priority) where.priority = filters.priority;
    if (filters.zone) machineWhere.zone = filters.zone;

    // Zone et societe portent toutes deux sur la machine : on les FUSIONNE
    // dans un seul `machine: {}`, sinon la seconde ecraserait la premiere.
    const machineFilter = { ...company, ...(filters.zone ? { zone: filters.zone } : {}) };
    const hasMachineFilter = Object.keys(machineFilter).length > 0;

    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        ...where,
        ...(hasMachineFilter ? { machine: machineFilter } : {}),
      },
      include: { machine: true, assignedTo: true },
      orderBy: { createdAt: 'desc' },
    });

    // Evenements : seulement COMPTES (total, par type, par jour). On agrege donc
    // en base plutot que de charger chaque ligne avec sa charge JSON et sa
    // machine : sur 30 jours de demo (~290 000 releves) l'ancienne lecture
    // prenait plus de deux minutes et depassait le timeout du proxy.
    const eventCounts = await this.countEvents(filters, this.rawCompanyId(user, companyId));
    // Calcul MTTR
    const resolvedTickets = tickets.filter(t => t.resolvedAt);
    const mttrValues = resolvedTickets.map(t => {
      return (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / 60000;
    });
    const mttr = mttrValues.length > 0 ? Math.round(mttrValues.reduce((a, b) => a + b, 0) / mttrValues.length) : 0;

    // Calcul temps d'arrêt total
    const totalDowntime = mttrValues.reduce((a, b) => a + b, 0);

    // Calcul MTBF par machine
    const machineTickets: Record<string, any[]> = {};
    tickets.forEach(t => {
      if (!machineTickets[t.machineId]) machineTickets[t.machineId] = [];
      machineTickets[t.machineId].push(t);
    });

    const mtbfValues: number[] = [];
    Object.values(machineTickets).forEach(mTickets => {
      const sorted = mTickets.sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      for (let i = 1; i < sorted.length; i++) {
        const gap = (new Date(sorted[i].createdAt).getTime() - new Date(sorted[i - 1].createdAt).getTime()) / 86400000;
        mtbfValues.push(gap);
      }
    });
    const mtbf = mtbfValues.length > 0 ? Math.round(mtbfValues.reduce((a, b) => a + b, 0) / mtbfValues.length * 10) / 10 : 0;

    // Alertes par type de capteur, et par jour (jour UTC, comme avant)
    const alertsByType: Record<string, number> = {};
    const alertsByDay: Record<string, number> = {};
    let totalAlerts = 0;
    for (const row of eventCounts) {
      const n = Number(row.count);
      alertsByType[row.sensorType] = (alertsByType[row.sensorType] || 0) + n;
      alertsByDay[row.day] = (alertsByDay[row.day] || 0) + n;
      totalAlerts += n;
    }

    // Downtime par jour
    const downtimeByDay: Record<string, number> = {};
    resolvedTickets.forEach(t => {
      const day = new Date(t.createdAt).toISOString().split('T')[0];
      const dur = (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / 60000;
      downtimeByDay[day] = (downtimeByDay[day] || 0) + dur;
    });

    // Stats par machine
    const machineStats = Object.entries(machineTickets).map(([machineId, mTickets]) => {
      const machine = mTickets[0]?.machine;
      const resolved = mTickets.filter((t: any) => t.resolvedAt);
      const durations = resolved.map((t: any) => (new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000);
      const machMttr = durations.length > 0 ? Math.round(durations.reduce((a: number, b: number) => a + b, 0) / durations.length) : 0;
      const totalDown = durations.reduce((a: number, b: number) => a + b, 0);

      return {
        machineId,
        machineName: machine?.name || 'Inconnu',
        zone: machine?.zone || '',
        brand: machine?.brand || '',
        totalAlerts: mTickets.length,
        totalDowntime: Math.round(totalDown),
        mttr: machMttr,
        status: machine?.status || 'OFF',
      };
    }).sort((a, b) => b.totalDowntime - a.totalDowntime);

    // Stats par technicien
    const techTickets: Record<string, any[]> = {};
    tickets.filter(t => t.userId).forEach(t => {
      if (!techTickets[t.userId!]) techTickets[t.userId!] = [];
      techTickets[t.userId!].push(t);
    });

    const techStats = Object.entries(techTickets).map(([userId, tTickets]) => {
      const user = tTickets[0]?.assignedTo;
      const resolved = tTickets.filter((t: any) => ['RESOLVED', 'VERIFIED', 'CLOSED'].includes(t.status));
      const durations = resolved.filter((t: any) => t.resolvedAt).map((t: any) => (new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000);
      const techMttr = durations.length > 0 ? Math.round(durations.reduce((a: number, b: number) => a + b, 0) / durations.length) : 0;
      const verified = tTickets.filter((t: any) => t.verificationStatus === 'PASSED').length;
      const inconsistencies = tTickets.filter((t: any) => t.inconsistencyDetected).length;

      return {
        userId,
        userName: user?.name || 'Inconnu',
        role: user?.role || '',
        zone: user?.zone || '',
        totalTickets: tTickets.length,
        resolved: resolved.length,
        mttr: techMttr,
        successRate: tTickets.length > 0 ? Math.round((verified / tTickets.length) * 100) : 0,
        inconsistencies,
      };
    }).sort((a, b) => a.mttr - b.mttr);

    return {
      summary: {
        totalAlerts,
        totalTickets: tickets.length,
        openTickets: tickets.filter(t => ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status)).length,
        resolvedTickets: resolvedTickets.length,
        totalDowntimeMinutes: Math.round(totalDowntime),
        mttr,
        mtbf,
        inconsistencies: tickets.filter(t => t.inconsistencyDetected).length,
      },
      alertsByType,
      alertsByDay: Object.entries(alertsByDay).map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day)),
      downtimeByDay: Object.entries(downtimeByDay).map(([day, minutes]) => ({ day, minutes: Math.round(minutes) })).sort((a, b) => a.day.localeCompare(b.day)),
      machineStats,
      techStats,
    };
  }

  /**
   * Nombre d'evenements par (jour UTC, type de capteur), filtres de la page
   * appliques.
   *
   * `$queryRaw` CONTOURNE l'extension de cloisonnement tenant : le `companyId`
   * est injecte ici explicitement. C'est la seule protection — comme dans
   * `DowntimeService`.
   */
  private countEvents(
    filters: { from?: string; to?: string; zone?: string; machineId?: string },
    companyId: string | null,
  ) {
    return this.prisma.$queryRaw<Array<{ day: string; sensorType: string; count: bigint }>>`
      SELECT
        to_char(date_trunc('day', e."createdAt"), 'YYYY-MM-DD') AS day,
        e."sensorType"::text AS "sensorType",
        COUNT(*) AS count
      FROM "Event" e
      JOIN "Machine" m ON m."id" = e."machineId"
      WHERE TRUE
        ${filters.from ? Prisma.sql`AND e."createdAt" >= ${new Date(filters.from)}` : Prisma.empty}
        ${filters.to ? Prisma.sql`AND e."createdAt" <= ${new Date(filters.to)}` : Prisma.empty}
        ${filters.machineId ? Prisma.sql`AND e."machineId" = ${filters.machineId}` : Prisma.empty}
        ${companyId ? Prisma.sql`AND m."companyId" = ${companyId}` : Prisma.empty}
        ${filters.zone ? Prisma.sql`AND m."zone" = ${filters.zone}` : Prisma.empty}
      GROUP BY 1, 2
    `;
  }

  /**
   * Societe a imposer dans une requete brute. `machineCriteria` ne convient
   * PAS ici : pour un role autre que SUPER_ADMIN il renvoie `{}`, parce que
   * l'extension tenant scope deja les requetes Prisma — ce qu'elle ne fait pas
   * pour `$queryRaw`. Meme regle que `DowntimeService.rawCompanyId`.
   */
  private rawCompanyId(user: AuthUser | undefined, explicit: string | undefined): string | null {
    if (user === undefined) return explicit ?? null;
    resolveCompanyFilter(user, explicit); // 403 si un non-SUPER_ADMIN vise une autre societe
    if (user.role === 'SUPER_ADMIN') return explicit ?? null;
    return user.companyId;
  }
}
