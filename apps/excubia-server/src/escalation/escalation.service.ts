import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReinforcementService } from './reinforcement.service';
import { DowntimeAlertsService } from './downtime-alerts.service';
import { PlannedStopsService } from './planned-stops.service';

/**
 * Façade exposing the escalation public surface used by EscalationController
 * (and by MqttGatewayService for triggerEscalation + isPlannedStop). Owns
 * rule/level CRUD, rule matching, escalation triggering, verifyResolution and
 * getEscalationHistory directly; delegates Reinforcement / Downtime / Planned
 * Stops to dedicated sibling services (extracted per domain-map D7/D8/D9).
 *
 * Behavior preserved 100% — every public method signature matches the
 * pre-cleanup EscalationService verbatim. The @Cron job was moved to
 * EscalationCronService (sibling); MqttGatewayService still imports
 * EscalationService and uses triggerEscalation / isPlannedStop unchanged.
 */
@Injectable()
export class EscalationService {
  private readonly logger = new Logger(EscalationService.name);

  constructor(
    private prisma: PrismaService,
    private reinforcement: ReinforcementService,
    private downtimeAlerts: DowntimeAlertsService,
    private plannedStops: PlannedStopsService,
  ) {}

  // ============================================
  // RÈGLES D'ESCALADE (configurées par l'admin)
  // ============================================

  async createRule(data: {
    name: string;
    zone?: string;
    machineType?: string;
    brand?: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    isDefault?: boolean;
  }) {
    return this.prisma.escalationRule.create({ data });
  }

  async getRules() {
    return this.prisma.escalationRule.findMany({
      include: { levels: { include: { users: true }, orderBy: { level: 'asc' } } },
    });
  }

  // ============================================
  // NIVEAUX D'ESCALADE (extensibles)
  // ============================================

  async addLevel(data: {
    ruleId: string;
    name: string;
    level: number;
    delayMinutes: number;
    channels: string[];
    userIds: string[];
  }) {
    const escalationLevel = await this.prisma.escalationLevel.create({
      data: {
        ruleId: data.ruleId,
        name: data.name,
        level: data.level,
        delayMinutes: data.delayMinutes,
        channels: data.channels,
      },
    });

    // Ajouter les utilisateurs à ce niveau
    for (const userId of data.userIds) {
      await this.prisma.escalationLevelUser.create({
        data: { levelId: escalationLevel.id, userId },
      });
    }

    return escalationLevel;
  }

  // ============================================
  // TROUVER LA BONNE RÈGLE POUR UN TICKET
  // ============================================

 async findMatchingRule(ticket: { machineId: string; priority: string }) {
    const machine = await this.prisma.machine.findUnique({
      where: { id: ticket.machineId },
    });
    if (!machine) return null;

    const include = { levels: { include: { users: true }, orderBy: { level: 'asc' as const } } };

    // 1. Le plus spécifique : zone + brand + machineType
    let rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, zone: machine.zone, brand: machine.brand, machineType: machine.type },
      include,
    });
    if (rule) return rule;

    // 2. Zone + brand
    rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, zone: machine.zone, brand: machine.brand, machineType: null },
      include,
    });
    if (rule) return rule;

    // 3. Zone + type
    rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, zone: machine.zone, brand: null, machineType: machine.type },
      include,
    });
    if (rule) return rule;

    // 4. Zone seule
    rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, zone: machine.zone, brand: null, machineType: null },
      include,
    });
    if (rule) return rule;

    // 5. Brand seule
    rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, brand: machine.brand, zone: null },
      include,
    });
    if (rule) return rule;

    // 6. Par priorité
    rule = await this.prisma.escalationRule.findFirst({
      where: { isActive: true, priority: ticket.priority as any, zone: null, brand: null },
      include,
    });
    if (rule) return rule;

    // 7. Fallback par défaut
    rule = await this.prisma.escalationRule.findFirst({
      where: { isDefault: true, isActive: true },
      include,
    });
    return rule;
  }

  // ============================================
  // DÉCLENCHER L'ESCALADE POUR UN TICKET
  // ============================================

  async triggerEscalation(ticketId: string, levelNumber: number) {
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });

    if (!ticket || ticket.status === 'CLOSED' || ticket.status === 'VERIFIED') return;
    // Si assigné, pas d'escalade (mais downtime continue)
    if (ticket.status === 'ASSIGNED' || ticket.status === 'IN_PROGRESS') return;

    const rule = await this.findMatchingRule({
      machineId: ticket.machineId,
      priority: ticket.priority,
    });

    if (!rule) return;

    const level = rule.levels.find((l) => l.level === levelNumber);
    if (!level) return;

    // Notifier chaque utilisateur du niveau
    for (const levelUser of level.users) {
      for (const channel of level.channels) {
        await this.prisma.escalationNotification.create({
          data: {
            ticketId,
            levelId: level.id,
            userId: levelUser.userId,
            channel,
          },
        });

        // TODO: Envoyer la vraie notification (push, sms, email)
        this.logger.log(
          `[ESCALADE] Niveau ${levelNumber} | ${channel} → User ${levelUser.userId} | Ticket ${ticketId}`,
        );
      }
    }

    return { level: levelNumber, notified: level.users.length, channels: level.channels };
  }

  // ============================================
  // NOTIFICATIONS TEMPS D'ARRÊT — delegated to DowntimeAlertsService (D8)
  // ============================================

  checkDowntime(ticketId: string) {
    return this.downtimeAlerts.checkDowntime(ticketId);
  }

  // ============================================
  // DEMANDE DE RENFORT — delegated to ReinforcementService (D7)
  // ============================================

  requestReinforcement(data: {
    ticketId: string;
    requestedById: string;
    requestedToId: string;
    message?: string;
    audioUrl?: string;
  }) {
    return this.reinforcement.requestReinforcement(data);
  }

  respondReinforcement(id: string, accept: boolean) {
    return this.reinforcement.respondReinforcement(id, accept);
  }

  getReinforcementsByTicket(ticketId: string) {
    return this.reinforcement.getReinforcementsByTicket(ticketId);
  }

  // ============================================
  // VÉRIFICATION POST-RÉSOLUTION
  // ============================================

  async verifyResolution(ticketId: string, sensorData: {
    currentOk: boolean;
    vibrationOk: boolean;
    towerOk: boolean;
    visionOk: boolean;
  }) {
    const allOk = sensorData.currentOk && sensorData.vibrationOk
      && sensorData.towerOk && sensorData.visionOk;

    if (allOk) {
      await this.prisma.repairOrder.update({
        where: { id: ticketId },
        data: {
          verificationStatus: 'PASSED',
          verificationDetails: sensorData as any,
          verifiedAt: new Date(),
          status: 'VERIFIED',
        },
      });
      this.logger.log(`[VÉRIFICATION] Ticket ${ticketId} → VALIDÉ par capteurs ✅`);
    } else {
      await this.prisma.repairOrder.update({
        where: { id: ticketId },
        data: {
          verificationStatus: 'FAILED',
          verificationDetails: sensorData as any,
          status: 'REOPENED',
          reopenedAt: new Date(),
          reopenReason: 'Capteurs indiquent que la machine est toujours en panne',
          inconsistencyDetected: true,
          inconsistencyDetails: `Capteurs: courant=${sensorData.currentOk}, vibration=${sensorData.vibrationOk}, tour=${sensorData.towerOk}, vision=${sensorData.visionOk}`,
        },
      });
      this.logger.warn(`[VÉRIFICATION] Ticket ${ticketId} → ÉCHOUÉ ❌ Machine toujours en panne`);
    }

    return { ticketId, passed: allOk, details: sensorData };
  }

  // ============================================
  // ARRÊTS PLANIFIÉS — delegated to PlannedStopsService (D9)
  // ============================================

  createPlannedStop(data: {
    machineId: string;
    type: 'SHIFT_CHANGE' | 'BREAK' | 'PREVENTIVE' | 'PRODUCTION_CHANGE' | 'CALIBRATION' | 'WEEKEND' | 'CUSTOM';
    description?: string;
    startAt: string;
    endAt: string;
    isRecurring?: boolean;
    recurrence?: string;
    createdBy: string;
  }) {
    return this.plannedStops.createPlannedStop(data);
  }

  getPlannedStops(machineId?: string) {
    return this.plannedStops.getPlannedStops(machineId);
  }

  deletePlannedStop(id: string) {
    return this.plannedStops.deletePlannedStop(id);
  }

  isPlannedStop(machineId: string): Promise<boolean> {
    return this.plannedStops.isPlannedStop(machineId);
  }

  // ============================================
  // RULE / LEVEL UPDATES + DELETES
  // ============================================

  async updateRule(id: string, data: any) {
    const { levels, ...ruleData } = data;
    return this.prisma.escalationRule.update({ where: { id }, data: ruleData });
  }

  async updateLevel(id: string, data: any) {
    const { userIds, ...levelData } = data;
    // Update level basic fields
    const updated = await this.prisma.escalationLevel.update({ where: { id }, data: levelData });
    // Si userIds fournis, mettre à jour les assignations
    if (Array.isArray(userIds)) {
      await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: id } });
      for (const userId of userIds) {
        await this.prisma.escalationLevelUser.create({
          data: { levelId: id, userId }
        });
      }
    }
    return updated;
  }

  async deleteRule(id: string) {
    const levels = await this.prisma.escalationLevel.findMany({ where: { ruleId: id } });
    for (const level of levels) {
      await this.prisma.escalationNotification.deleteMany({ where: { levelId: level.id } });
      await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: level.id } });
    }
    await this.prisma.escalationLevel.deleteMany({ where: { ruleId: id } });
    return this.prisma.escalationRule.delete({ where: { id } });
  }

  async deleteLevel(id: string) {
    await this.prisma.escalationNotification.deleteMany({ where: { levelId: id } });
    await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: id } });
    return this.prisma.escalationLevel.delete({ where: { id } });
  }

  // ============================================
  // HISTORIQUE ESCALADE PAR TICKET
  // ============================================

  async getEscalationHistory(ticketId: string) {
    return this.prisma.escalationNotification.findMany({
      where: { ticketId },
      include: { level: true, user: true },
      orderBy: { sentAt: 'asc' },
    });
  }
}
