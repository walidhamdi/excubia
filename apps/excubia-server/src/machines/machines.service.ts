import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import {
  assertMachineInCompany,
  assertTechnicianInCompany,
  assertZoneInCompany,
} from '../prisma/assert-same-company';
import { resolveCompanyFilter, resolveTargetCompany } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import { MACHINE_VIEW, withJetsonPresence } from './machine-view';
import { LivenessRegistry } from '../common/liveness-registry';
import { MachineHeartbeatService } from './machine-heartbeat.service';
import { MachineLearningService } from './machine-learning.service';
import { MachineSleepWakeService } from './machine-sleep-wake.service';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';
import { MachineUpdateBroadcaster } from '../mqtt-gateway/machine-update-broadcaster';
import { InvalidationBus } from '../redis/invalidation-bus';

/**
 * Façade exposing the machine CRUD + register surface, plus thin delegating
 * wrappers for heartbeat / learning / sleep-wake so the existing controller
 * imports (and any external consumers) keep working unchanged. The actual
 * implementations live in MachineHeartbeatService, MachineLearningService and
 * MachineSleepWakeService.
 *
 * Behavior preserved 100% — every public method's signature and return type
 * matches the pre-cleanup MachinesService verbatim.
 */
@Injectable()
export class MachinesService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    // Raw client, used only for the same-company assertions on link mutations:
    // those need to look a row up unfiltered and compare its company
    // explicitly, rather than infer ownership from an empty scoped result.
    private rawPrisma: PrismaService,
    private heartbeat: MachineHeartbeatService,
    private learning: MachineLearningService,
    private sleepWake: MachineSleepWakeService,
    private liveness: LivenessRegistry,
    // Creer, renommer ou supprimer une machine change ce que l'ingestion MQTT
    // resout pour un identifiant de topic (repli par nom compris).
    private targets: IngestTargetCache,
    // Les AUTRES ecrans voyaient ces changements parce que l'ingestion
    // re-diffusait la machine a chaque trame. Elle ne le fait plus qu'au
    // changement de statut : chaque ecriture diffuse desormais la sienne.
    private broadcaster: MachineUpdateBroadcaster,
    private bus: InvalidationBus,
  ) {}

  /**
   * TenantPrisma already restricts this to the caller's company. The extra
   * filter here is the per-role narrowing on top: a technician sees only the
   * machines assigned to them, not their whole factory.
   */
  async findAll(user?: AuthUser, companyId?: string) {
    const assignedOnly =
      user?.role === 'TECHNICIAN' ? { technicians: { some: { userId: user.id } } } : {};
    // Only bites for SUPER_ADMIN, whose reads are unscoped: it is the company
    // selector in the dashboard. For everyone else TenantPrisma has already
    // applied the filter and this resolves to nothing.
    const companyFilter = user ? resolveCompanyFilter(user, companyId) : {};
    const machines = await this.prisma.machine.findMany({
      where: { ...assignedOnly, ...companyFilter },
      // Projection PARTAGEE avec la diffusion temps reel — voir machine-view.ts.
      include: MACHINE_VIEW,
    });
    const threshold = (id: string) => this.liveness.thresholdFor(id);
    return machines.map((m) => withJetsonPresence(m, threshold));
  }

  async findOne(id: string, user?: AuthUser) {
    const machine = await this.prisma.machine.findUnique({
      where: { id },
      // Projection PARTAGEE avec la diffusion temps reel — voir machine-view.ts.
      include: MACHINE_VIEW,
    });
    // Also the out-of-tenant case: TenantPrisma filtered the row out, so a
    // guessed id is indistinguishable from a nonexistent one.
    if (!machine) throw new NotFoundException('Machine introuvable');

    if (user?.role === 'TECHNICIAN' && !machine.technicians.some((t) => t.technician.id === user.id)) {
      throw new NotFoundException('Machine introuvable');
    }
    return withJetsonPresence(machine, (id) => this.liveness.thresholdFor(id));
  }

  /**
   * Declares a machine from the dashboard, before any Jetson exists for it.
   *
   * The server mints the matricule (Prisma's uuid default) and returns it: that
   * string is what gets flashed onto the Jetson, which later calls
   * POST /machines/register to bind itself to this row. Until then the machine
   * is unlinked — `lastKnownIp` is null and the status stays OFF.
   */
  async create(
    data: {
      name: string;
      type?: string;
      brand?: string;
      line?: string;
      zoneId?: string | null;
      /** SUPER_ADMIN only — which company to create it in. */
      companyId?: string;
    },
    user: AuthUser,
  ) {
    const name = data?.name?.trim();
    if (!name) throw new BadRequestException('Nom de machine requis');
    const companyId = resolveTargetCompany(user, data.companyId);

    // Machine.zone (text) stays the escalation / analytics key, so it is
    // derived from the zone rather than typed in independently.
    const zone = data.zoneId
      ? await assertZoneInCompany(this.rawPrisma, data.zoneId, companyId)
      : null;

    const created = await this.prisma.machine.create({
      data: {
        name,
        type: data.type ?? '',
        brand: data.brand ?? '',
        line: data.line,
        zone: zone?.name ?? '',
        zoneId: zone?.id ?? null,
        companyId,
      },
      include: { assignedZone: { select: { id: true, name: true } } },
    });
    await this.targets.invalidateAll();
    return created;
  }

  /**
   * The company a machine-scoped mutation acts on: their own for a
   * tenant-bound caller, the machine's for SUPER_ADMIN (which has none).
   * Resolving it from the machine keeps the same-company assertions meaningful
   * for both.
   */
  private async companyForMachine(machineId: string, user: AuthUser): Promise<string> {
    if (user.role !== 'SUPER_ADMIN') return resolveTargetCompany(user);
    const machine = await this.rawPrisma.machine.findUnique({
      where: { id: machineId },
      select: { companyId: true },
    });
    if (!machine) throw new NotFoundException('Machine introuvable');
    return machine.companyId;
  }

  async update(id: string, data: any) {
    // zoneId / companyId / matricule are not editable through the generic
    // update: the first has a dedicated endpoint that keeps Machine.zone in
    // sync, and the other two are identity.
    const { companyId: _c, zoneId: _z, matricule: _m, ...safe } = data ?? {};
    const updated = await this.prisma.machine.update({ where: { id }, data: safe });
    await this.targets.invalidateAll();
    await this.broadcaster.broadcast(id);
    return updated;
  }

  async delete(id: string) {
    const deleted = await this.prisma.machine.delete({ where: { id } });
    await this.targets.invalidateAll();
    // Diffuse, pas appele : l'enregistreur d'etats et le registre d'episodes
    // vivent dans le processus qui INGERE, qui n'est pas forcement celui-ci.
    await this.bus.publish('machine-deleted', { machineId: id });
    return deleted;
  }

  // ============================================
  // Affectation zone / techniciens
  // ============================================

  /**
   * Assigns the machine to a zone, or detaches it when `zoneId` is null.
   *
   * Machine.zone (text) is written in the same breath: escalation rule matching
   * and the analytics zone filter still read that column, so letting it drift
   * from assignedZone would quietly reroute escalations.
   */
  async setZone(machineId: string, zoneId: string | null, user: AuthUser) {
    const companyId = await this.companyForMachine(machineId, user);
    await assertMachineInCompany(this.rawPrisma, machineId, companyId);

    if (zoneId === null) {
      // Empty label rather than the stale one: an unassigned machine must not
      // keep matching its old zone's escalation rules.
      const detached = await this.prisma.machine.update({
        where: { id: machineId },
        data: { zoneId: null, zone: '' },
        include: { assignedZone: { select: { id: true, name: true } } },
      });
      await this.broadcaster.broadcast(machineId);
      return detached;
    }

    const zone = await assertZoneInCompany(this.rawPrisma, zoneId, companyId);
    const assigned = await this.prisma.machine.update({
      where: { id: machineId },
      data: { zoneId: zone.id, zone: zone.name },
      include: { assignedZone: { select: { id: true, name: true } } },
    });
    await this.broadcaster.broadcast(machineId);
    return assigned;
  }

  async listTechnicians(machineId: string, user: AuthUser) {
    const companyId = await this.companyForMachine(machineId, user);
    await assertMachineInCompany(this.rawPrisma, machineId, companyId);
    const links = await this.prisma.machineTechnician.findMany({
      where: { machineId },
      include: { technician: { select: { id: true, name: true, email: true, phone: true, skills: true } } },
      orderBy: { assignedAt: 'asc' },
    });
    return links.map((link) => ({ ...link.technician, assignedAt: link.assignedAt }));
  }

  /** Idempotent: re-assigning an already-assigned technician is a no-op. */
  async assignTechnician(machineId: string, userId: string, user: AuthUser) {
    const companyId = await this.companyForMachine(machineId, user);
    await assertMachineInCompany(this.rawPrisma, machineId, companyId);
    // The technician must belong to the SAME company as the machine, not
    // merely to the caller's — that is what stops a machine being handed to
    // another factory's staff.
    await assertTechnicianInCompany(this.rawPrisma, userId, companyId);
    await this.prisma.machineTechnician.upsert({
      where: { machineId_userId: { machineId, userId } },
      update: {},
      create: { machineId, userId },
    });
    await this.broadcaster.broadcast(machineId);
    return this.listTechnicians(machineId, user);
  }

  async unassignTechnician(machineId: string, userId: string, user: AuthUser) {
    const companyId = await this.companyForMachine(machineId, user);
    await assertMachineInCompany(this.rawPrisma, machineId, companyId);
    await this.prisma.machineTechnician.deleteMany({ where: { machineId, userId } });
    await this.broadcaster.broadcast(machineId);
    return this.listTechnicians(machineId, user);
  }

  // ============================================
  // Panneaux de configuration machine
  // ============================================

  /** Evenements de la machine, du plus recent au plus ancien. */
  async timeline(machineId: string, user: AuthUser, skip: number, take: number) {
    // Passe par findOne : 404 hors societe, et un technicien non assigne ne
    // peut pas lire la timeline d'une machine qui n'est pas la sienne.
    await this.findOne(machineId, user);
    const limit = Math.min(Math.max(take, 1), 100);
    const [items, total] = await Promise.all([
      this.prisma.event.findMany({
        where: { machineId },
        orderBy: { createdAt: 'desc' },
        skip: Math.max(skip, 0),
        take: limit,
      }),
      this.prisma.event.count({ where: { machineId } }),
    ]);
    return { items, total, skip: Math.max(skip, 0), take: limit };
  }

  /**
   * HISTORIQUE DE PANNES d'une machine — ce qu'un technicien doit lire en
   * arrivant devant elle.
   *
   * Distinct de `timeline()`, et la distinction compte : `timeline` liste les
   * RELEVES capteurs (des dizaines de milliers, illisibles pour un humain).
   * Ceci liste les PANNES : ce qui s'est cassé, qui l'a réparé, comment, et
   * avec quels enregistrements.
   *
   * Lecture seule, aucune donnee nouvelle — tout existe deja dans
   * `RepairOrder`. Ce qui manquait etait la question, pas les faits.
   */
  async faultHistory(machineId: string, user: AuthUser, take = 20) {
    // Passe par findOne : 404 hors societe, et un technicien non assigne ne
    // lit pas l'historique d'une machine qui n'est pas la sienne.
    await this.findOne(machineId, user);

    const orders = await this.prisma.repairOrder.findMany({
      where: { machineId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 100),
      include: {
        assignedTo: { select: { id: true, name: true } },
        event: { select: { sensorType: true, state: true } },
      },
    });

    return orders.map((o) => ({
      id: o.id,
      errorCode: o.errorCode,
      description: o.description,
      priority: o.priority,
      status: o.status,
      metric: o.event?.sensorType ?? null,
      openedAt: o.createdAt,
      resolvedAt: o.resolvedAt,
      closedAt: o.closedAt,
      /**
       * Temps de reparation, CALCULE et non stocke.
       *
       * `resolvedAt - createdAt` est le seul chiffre disponible aujourd'hui.
       * Il mesure « ouverture -> resolution », ce qui inclut le temps
       * d'attente avant qu'un technicien s'en saisisse — donc PAS le temps de
       * reparation au sens strict. Le distinguer demanderait de dater la prise
       * en charge, ce que la tranche « dossier de resolution » apportera.
       */
      minutesToResolve:
        o.resolvedAt && o.createdAt
          ? Math.round((o.resolvedAt.getTime() - o.createdAt.getTime()) / 60000)
          : null,
      resolvedBy: o.assignedTo?.name ?? null,
      report: o.report,
      actionTaken: o.actionTaken,
      partsUsed: o.partsUsed,
      // Les enregistrements du terrain — c'est souvent la seule trace de ce
      // qui a REELLEMENT ete fait.
      photos: o.reportImages,
      audio: o.reportAudio,
      feedbackType: o.feedbackType,
    }));
  }

  async plannedStops(machineId: string, user: AuthUser) {
    await this.findOne(machineId, user);
    return this.prisma.plannedStop.findMany({
      where: { machineId },
      orderBy: { startAt: 'desc' },
    });
  }

  async createPlannedStop(
    machineId: string,
    data: { type: string; description?: string; startAt: string; endAt: string },
    user: AuthUser,
  ) {
    await this.findOne(machineId, user);
    const startAt = new Date(data.startAt);
    const endAt = new Date(data.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('Dates invalides');
    }
    if (endAt <= startAt) {
      throw new BadRequestException('La fin doit suivre le debut');
    }
    return this.prisma.plannedStop.create({
      data: {
        machineId,
        type: data.type as never,
        description: data.description,
        startAt,
        endAt,
        createdBy: user.id,
      },
    });
  }

  /** TenantPrisma borne la suppression a la societe : hors perimetre => P2025 => 404. */
  deletePlannedStop(stopId: string) {
    return this.prisma.plannedStop.delete({ where: { id: stopId } });
  }

  /**
   * Analytics conversationnelle — STUB.
   *
   * Aucun moteur n'est branche. On renvoie `answered: false` avec le contexte
   * reel de la machine (ce qu'on SAIT), et surtout aucune reponse inventee :
   * une analyse plausible mais fausse serait plus nuisible qu'un refus clair.
   */
  async analyticsQuery(machineId: string, question: string, user: AuthUser) {
    const machine = await this.findOne(machineId, user);
    if (!question.trim()) throw new BadRequestException('Question vide');

    // Deux comptages plutot que de charger les collections : `findOne`
    // n'embarque plus l'historique (voir MACHINE_VIEW).
    const [eventsCount, openRepairOrders] = await Promise.all([
      this.prisma.event.count({ where: { machineId: machine.id } }),
      this.prisma.repairOrder.count({
        where: { machineId: machine.id, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } },
      }),
    ]);

    return {
      answered: false,
      question,
      reason: 'NO_ANALYTICS_ENGINE',
      detail:
        "Le moteur d'analyse conversationnelle n'est pas encore branche. " +
        'Aucune reponse ne peut etre produite pour le moment.',
      // Contexte factuel, verifiable — pas une analyse.
      context: {
        machine: machine.name,
        eventsCount,
        openRepairOrders,
      },
    };
  }

  // ============================================
  // Delegating wrappers — preserve public API
  // ============================================

  getHeartbeat(machineId: string) {
    return this.heartbeat.getHeartbeat(machineId);
  }

  getAllHeartbeats(user?: AuthUser, companyId?: string) {
    return this.heartbeat.getAllHeartbeats(user, companyId);
  }

  setLearningMode(id: string, mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE', durationDays?: number) {
    return this.learning.setLearningMode(id, mode, durationDays);
  }

  getLearningStatus(id: string) {
    return this.learning.getLearningStatus(id);
  }

  setSleepMode(
    id: string,
    sleep: boolean,
    reason?: string,
    durationMinutes?: number,
    autoWake?: boolean,
    source?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    return this.sleepWake.setSleepMode(id, sleep, reason, durationMinutes, autoWake, source, userId);
  }

  wake(
    id: string,
    method: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    return this.sleepWake.wake(id, method, userId);
  }

  wakeExtend(id: string, additionalMinutes: number, userId?: string) {
    return this.sleepWake.wakeExtend(id, additionalMinutes, userId);
  }

  getSleepHistory(id: string) {
    return this.sleepWake.getSleepHistory(id);
  }
}
