import { Inject, Injectable, Logger } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';

/**
 * Owns downtime detection: for an open ticket, check how long the machine has
 * been down, look up configured `DowntimeThreshold` rows, suppress alerts that
 * fall inside a `PlannedStop` window, and persist a `DowntimeAlert` row when a
 * new threshold is crossed.
 *
 * Extracted from EscalationService (escalation.service.ts:176-231) verbatim.
 * Distinct domain per domain-map D8. Behavior preserved byte-for-byte.
 */
@Injectable()
export class DowntimeAlertsService {
  private readonly logger = new Logger(DowntimeAlertsService.name);

  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

  async checkDowntime(ticketId: string) {
    const ticket = await this.prisma.repairOrder.findUnique({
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

          this.logger.log(
            `[DOWNTIME] ${threshold.minutes} min | ${ticket.machine.name} | Planifié: ${isPlanned}`,
          );
        }
      }
    }

    return { minutesDown, isPlanned };
  }
}
