import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EscalationService } from './escalation.service';
import { EscalationDeliveryService } from './escalation-delivery.service';

/**
 * Owns the every-30s job that scans pending tickets and triggers escalation
 * notifications when delay thresholds have elapsed. Extracted from
 * EscalationService.checkPendingTickets (escalation.service.ts:419-467)
 * verbatim; behavior preserved byte-for-byte.
 *
 * Lives in its own service to centralize the @Cron declaration and to keep
 * the orchestration concern separate from the rule/level CRUD concern that
 * still lives in EscalationService.
 */
@Injectable()
export class EscalationCronService {
  private readonly logger = new Logger(EscalationCronService.name);

  constructor(
    private prisma: PrismaService,
    private escalation: EscalationService,
    private delivery: EscalationDeliveryService,
  ) {}

  // ============================================
  // CRON - Vérifie toutes les 30s les tickets non pris en charge
  // ============================================
  @Cron('*/30 * * * * *')
  async checkPendingTickets() {
    const now = Date.now();
    // Tickets OPEN ou ASSIGNED non résolus
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] },
      },
      include: { machine: true },
    });

    for (const ticket of tickets) {
      const createdAt = new Date(ticket.createdAt).getTime();
      const elapsedMinutes = Math.floor((now - createdAt) / 60000);

      // Trouver la règle d'escalade pour cette machine
      const rule = await this.escalation.findMatchingRule(ticket);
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
        this.logger.log(`[CRON ESCALADE] Ticket ${ticket.id.slice(0, 8)} → Niveau ${level.level} (${elapsedMinutes} min)`);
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

        // …et la LIVRER. La trace en base disait qui aurait du etre prevenu ;
        // elle ne prevenait personne. C'est le maillon qui manquait.
        await this.delivery.deliver({
          ticketId: ticket.id,
          machineName: ticket.machine?.name ?? 'machine inconnue',
          levelNumber: level.level,
          userIds: level.users.map((u: { userId: string }) => u.userId),
          description: ticket.description,
        });
      }
    }
  }
}
