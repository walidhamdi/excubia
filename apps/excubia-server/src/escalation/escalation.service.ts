import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EscalationService {
  constructor(private prisma: PrismaService) {}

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
    const ticket = await this.prisma.ticket.findUnique({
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
        console.log(
          `[ESCALADE] Niveau ${levelNumber} | ${channel} → User ${levelUser.userId} | Ticket ${ticketId}`,
        );
      }
    }

    return { level: levelNumber, notified: level.users.length, channels: level.channels };
  }

  // ============================================
  // NOTIFICATIONS TEMPS D'ARRÊT (continue même si assigné)
  // ============================================

  async checkDowntime(ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });

    if (!ticket || ticket.status === 'CLOSED' || ticket.status === 'VERIFIED') return;

    const minutesDown = Math.floor(
      (Date.now() - ticket.createdAt.getTime()) / 60000,
    );

    // Vérifier si c'est un arrêt planifié
    const plannedStop = await this.prisma.plannedStop.findFirst({
      where: {
        machineId: ticket.machineId,
        startAt: { lte: new Date() },
        endAt: { gte: new Date() },
      },
    });

    const isPlanned = !!plannedStop;

    // Chercher les seuils configurés
    const thresholds = await this.prisma.downtimeThreshold.findMany({
      where: { isActive: true },
      orderBy: { minutes: 'asc' },
    });

    for (const threshold of thresholds) {
      if (minutesDown >= threshold.minutes) {
        // Vérifier si on a déjà envoyé cette alerte
        const existing = await this.prisma.downtimeAlert.findFirst({
          where: { ticketId, minutesDown: threshold.minutes },
        });

        if (!existing) {
          await this.prisma.downtimeAlert.create({
            data: {
              ticketId,
              minutesDown: threshold.minutes,
              notifiedTo: threshold.notifyUsers,
              message: `${ticket.machine.name} arrêtée depuis ${threshold.minutes} min${isPlanned ? ' (arrêt planifié en cours)' : ''}`,
              isPlanned,
            },
          });

          console.log(
            `[DOWNTIME] ${threshold.minutes} min | ${ticket.machine.name} | Planifié: ${isPlanned}`,
          );
        }
      }
    }

    return { minutesDown, isPlanned };
  }

  // ============================================
  // DEMANDE DE RENFORT
  // ============================================

  async requestReinforcement(data: {
    ticketId: string;
    requestedById: string;
    requestedToId: string;
    message?: string;
    audioUrl?: string;
  }) {
    const request = await this.prisma.reinforcementRequest.create({
      data,
      include: { requestedBy: true, requestedTo: true, ticket: true },
    });

    console.log(
      `[RENFORT] ${request.requestedBy.name} demande l'aide de ${request.requestedTo.name}`,
    );

    return request;
  }

  async respondReinforcement(id: string, accept: boolean) {
    const request = await this.prisma.reinforcementRequest.update({
      where: { id },
      data: {
        status: accept ? 'ACCEPTED' : 'DECLINED',
        respondedAt: new Date(),
      },
      include: { requestedBy: true, requestedTo: true },
    });

    console.log(
      `[RENFORT] ${request.requestedTo.name} a ${accept ? 'ACCEPTÉ' : 'REFUSÉ'} la demande`,
    );

    return request;
  }

  async getReinforcementsByTicket(ticketId: string) {
    return this.prisma.reinforcementRequest.findMany({
      where: { ticketId },
      include: { requestedBy: true, requestedTo: true },
    });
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
      await this.prisma.ticket.update({
        where: { id: ticketId },
        data: {
          verificationStatus: 'PASSED',
          verificationDetails: sensorData as any,
          verifiedAt: new Date(),
          status: 'VERIFIED',
        },
      });
      console.log(`[VÉRIFICATION] Ticket ${ticketId} → VALIDÉ par capteurs ✅`);
    } else {
      await this.prisma.ticket.update({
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
      console.log(`[VÉRIFICATION] Ticket ${ticketId} → ÉCHOUÉ ❌ Machine toujours en panne`);
    }

    return { ticketId, passed: allOk, details: sensorData };
  }

  // ============================================
  // ARRÊTS PLANIFIÉS
  // ============================================

  async createPlannedStop(data: {
    machineId: string;
    type: 'SHIFT_CHANGE' | 'BREAK' | 'PREVENTIVE' | 'PRODUCTION_CHANGE' | 'CALIBRATION' | 'WEEKEND' | 'CUSTOM';
    description?: string;
    startAt: string;
    endAt: string;
    isRecurring?: boolean;
    recurrence?: string;
    createdBy: string;
  }) {
    return this.prisma.plannedStop.create({
      data: {
        ...data,
        startAt: new Date(data.startAt),
        endAt: new Date(data.endAt),
      },
      include: { machine: true },
    });
  }

  async getPlannedStops(machineId?: string) {
    return this.prisma.plannedStop.findMany({
      where: machineId ? { machineId } : {},
      include: { machine: true },
      orderBy: { startAt: 'asc' },
    });
  }
  
  async deletePlannedStop(id: string) {
    return this.prisma.plannedStop.delete({ where: { id } });
  }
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

  async isPlannedStop(machineId: string): Promise<boolean> {
    const stop = await this.prisma.plannedStop.findFirst({
      where: {
        machineId,
        startAt: { lte: new Date() },
        endAt: { gte: new Date() },
      },
    });
    return !!stop;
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
  // ============================================
  // CRON - Vérifie toutes les 30s les tickets non pris en charge
  // ============================================
  @Cron('*/30 * * * * *')
  async checkPendingTickets() {
    const now = Date.now();
    // Tickets OPEN ou ASSIGNED non résolus
    const tickets = await this.prisma.ticket.findMany({
      where: {
        status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] },
      },
      include: { machine: true },
    });

    for (const ticket of tickets) {
      const createdAt = new Date(ticket.createdAt).getTime();
      const elapsedMinutes = Math.floor((now - createdAt) / 60000);

      // Trouver la règle d'escalade pour cette machine
      const rule = await this.findMatchingRule(ticket);
      if (!rule || !rule.levels) continue;

      // Si le ticket est déjà pris en charge, ne pas escalader
      if (ticket.status !== 'OPEN') continue;

      // Pour chaque niveau, vérifier s'il doit être déclenché
      for (const level of rule.levels.sort((a: any, b: any) => a.level - b.level)) {
        if (elapsedMinutes < level.delayMinutes) continue;

        // Vérifier si déjà notifié
        const existing = await this.prisma.escalationNotification.findFirst({
          where: { ticketId: ticket.id, levelId: level.id },
        });
        if (existing) continue;

        // Déclencher la notification
        console.log(`[CRON ESCALADE] Ticket ${ticket.id.slice(0, 8)} → Niveau ${level.level} (${elapsedMinutes} min)`);
        for (const levelUser of level.users) {
          for (const channel of level.channels) {
            await this.prisma.escalationNotification.create({
              data: {
                ticketId: ticket.id,
                levelId: level.id,
                userId: levelUser.userId,
                channel,
              },
            });
          }
        }
      }
    }
  }
 }