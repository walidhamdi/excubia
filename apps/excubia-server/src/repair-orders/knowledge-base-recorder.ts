import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Records the side-effect write to the KnowledgeBase that occurs when a ticket
 * is resolved with an error code: either increments occurrences on an existing
 * row, or creates a new (admin-completable) row.
 *
 * Extracted from RepairOrdersService.resolve() to give the cross-domain write
 * a named, single-responsibility home. Behavior preserved byte-for-byte from
 * the original inline implementation. The dependency direction
 * (RepairOrdersService → KnowledgeBaseRecorder) is unchanged for this phase;
 * inverting it (audit BE-8) is canonical Phase 4 work and intentionally
 * deferred.
 */
@Injectable()
export class KnowledgeBaseRecorder {
  private readonly logger = new Logger(KnowledgeBaseRecorder.name);

  constructor(private prisma: PrismaService) {}

  async recordResolution(ticket: {
    errorCode: string | null;
    description: string | null;
    machine: { type: string; brand: string } | null;
  }) {
    if (!ticket.errorCode) return;

    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { errorCode: ticket.errorCode },
    });

    if (existing) {
      // Incrémenter juste les occurrences — les solutions sont validées manuellement par l'admin
      await this.prisma.knowledgeBase.update({
        where: { id: existing.id },
        data: {
          occurrences: { increment: 1 },
        },
      });
      this.logger.log(`[KNOWLEDGE] Fiche #${ticket.errorCode} — ${existing.occurrences + 1} occurrences`);
    } else {
      // Créer une fiche vide, l'admin la complétera
      await this.prisma.knowledgeBase.create({
        data: {
          errorCode: ticket.errorCode,
          title: ticket.description || `Erreur ${ticket.errorCode}`,
          machineType: ticket.machine?.type || '',
          brand: ticket.machine?.brand || '',
          solutions: [],
          symptoms: [],
          causes: [],
          partsNeeded: [],
          occurrences: 1,
        },
      });
      this.logger.log(`[KNOWLEDGE] Nouvelle fiche créée pour #${ticket.errorCode} — à compléter par l'admin`);
    }
  }
}
