import { Inject, Injectable, Logger } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';

/**
 * Owns the `ReinforcementRequest` lifecycle: a technician asks a peer for help
 * on an open ticket, the peer accepts or declines.
 *
 * Extracted from EscalationService (escalation.service.ts:237-278) verbatim.
 * Distinct domain per domain-map D7. Behavior preserved byte-for-byte.
 */
@Injectable()
export class ReinforcementService {
  private readonly logger = new Logger(ReinforcementService.name);

  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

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

    this.logger.log(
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

    this.logger.log(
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
}
