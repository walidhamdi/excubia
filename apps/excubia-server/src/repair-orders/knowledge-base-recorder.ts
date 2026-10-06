import { Inject, Injectable, Logger } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import {
  cardCandidatesWhere,
  cardMachineValues,
  pickCard,
} from '../knowledge/knowledge-card-key';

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

  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

  async recordResolution(ticket: {
    errorCode: string | null;
    description: string | null;
    machine: { type: string; brand: string; companyId?: string } | null;
  }) {
    if (!ticket.errorCode) return;

    /**
     * La deduplication est bornee A LA SOCIETE DE LA MACHINE.
     *
     * `TenantPrisma` borne deja cette lecture pour un role tenant — mais PAS
     * pour un SUPER_ADMIN, dont les requetes ne sont pas scopees. Un
     * proprietaire de plateforme resolvant un ordre incrementait donc les
     * occurrences de la fiche d'une AUTRE societe, la premiere trouvee portant
     * ce code erreur. Les codes erreur KOMAX etant les memes partout, le cas
     * n'a rien de theorique.
     *
     * Le filtre est explicite et non delegue : c'est la seule facon qu'il
     * tienne quel que soit l'appelant.
     */
    //
    // Et la fiche est celle de CETTE machine (type + marque), ou a defaut la
    // fiche generique de la societe — plus la premiere portant ce code
    // (EXCUBIA-46). Meme regle que la lecture : `knowledge-card-key.ts`.
    const machine = ticket.machine;
    const existing = machine?.companyId
      ? pickCard(
          await this.prisma.knowledgeBase.findMany({
            where: cardCandidatesWhere(
              ticket.errorCode,
              machine.companyId,
              machine,
            ),
            orderBy: { createdAt: 'asc' },
          }),
          machine,
        )
      : await this.prisma.knowledgeBase.findFirst({
          where: { errorCode: ticket.errorCode, ...cardMachineValues(machine) },
        });

    if (existing) {
      // Incrémenter juste les occurrences — les solutions sont validées manuellement par l'admin
      await this.prisma.knowledgeBase.update({
        where: { id: existing.id },
        data: {
          occurrences: { increment: 1 },
        },
      });
      this.logger.log(
        `[KNOWLEDGE] Fiche #${ticket.errorCode} — ${existing.occurrences + 1} occurrences`,
      );
    } else {
      // Créer une fiche vide, l'admin la complétera
      await this.prisma.knowledgeBase.create({
        data: {
          errorCode: ticket.errorCode,
          title: ticket.description || `Erreur ${ticket.errorCode}`,
          ...cardMachineValues(machine),
          ...(ticket.machine?.companyId
            ? { companyId: ticket.machine.companyId }
            : {}),
          solutions: [],
          symptoms: [],
          causes: [],
          partsNeeded: [],
          occurrences: 1,
        },
      });
      this.logger.log(
        `[KNOWLEDGE] Nouvelle fiche créée pour #${ticket.errorCode} — à compléter par l'admin`,
      );
    }
  }
}
