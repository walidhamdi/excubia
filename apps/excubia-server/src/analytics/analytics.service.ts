import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async getSystemHealth() {
    const machines = await this.prisma.machine.findMany();
    const totalEvents = await this.prisma.event.count();
    const totalTickets = await this.prisma.repairOrder.count();
    const openTickets = await this.prisma.repairOrder.count({ where: { status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } } });
    const users = await this.prisma.user.count();

    const jetsons = machines
      .filter(m => (m.config as any)?.jetsonIp)
      .map(m => ({
        machineId: m.id,
        machineName: m.name,
        zone: m.zone,
        ip: (m.config as any)?.jetsonIp,
        sensors: (m.config as any)?.sensors || [],
        registeredAt: (m.config as any)?.registeredAt,
        status: m.status,
        lastHealthUpdate: (m.config as any)?.lastHealth || null,
      }));

    const machinesWithoutJetson = machines.filter(m => !(m.config as any)?.jetsonIp);

    return {
      server: {
        uptime: process.uptime(),
        nodeVersion: process.version,
        memoryUsage: process.memoryUsage(),
        platform: process.platform,
      },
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
  async getKpis(filters: {
    from?: string;
    to?: string;
    zone?: string;
    machineId?: string;
    userId?: string;
    priority?: string;
  }) {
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

    // Tickets avec filtre zone via machine
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        ...where,
        ...(filters.zone ? { machine: { zone: filters.zone } } : {}),
      },
      include: { machine: true, assignedTo: true },
      orderBy: { createdAt: 'desc' },
    });

    // Événements
    const events = await this.prisma.event.findMany({
      where: {
        ...(filters.from || filters.to ? { createdAt: where.createdAt } : {}),
        ...(filters.machineId ? { machineId: filters.machineId } : {}),
        ...(filters.zone ? { machine: { zone: filters.zone } } : {}),
      },
      include: { machine: true },
    });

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

    // Alertes par type de capteur
    const alertsByType: Record<string, number> = {};
    events.forEach(e => {
      alertsByType[e.sensorType] = (alertsByType[e.sensorType] || 0) + 1;
    });

    // Alertes par jour
    const alertsByDay: Record<string, number> = {};
    events.forEach(e => {
      const day = new Date(e.createdAt).toISOString().split('T')[0];
      alertsByDay[day] = (alertsByDay[day] || 0) + 1;
    });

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
        totalAlerts: events.length,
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
}