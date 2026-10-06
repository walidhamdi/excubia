import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  cardCandidatesWhere,
  pickCard,
  type KnowledgeMachine,
} from '../knowledge/knowledge-card-key';

/**
 * Looks up the KnowledgeBase card for an errorCode ON THIS MACHINE and, when
 * one exists, returns the formatted "Solution connue: …" suffix that gets
 * appended to the ticket description.
 *
 * LECTURE PURE (EXCUBIA-46). Elle incrementait `occurrences` : chaque panne
 * etait donc comptee deux fois (ici a l'ouverture, puis a la resolution par
 * `KnowledgeBaseRecorder`). Le compteur n'avance plus qu'a la resolution.
 *
 * Correspondance : voir `knowledge-card-key.ts` — meme societe, meme code,
 * meme type + marque, ou a defaut une fiche generique de la societe. Jamais la
 * fiche d'une autre societe : ce service tourne sur un Prisma non scope.
 */
@Injectable()
export class KnowledgeBaseHintProvider {
  constructor(private prisma: PrismaService) {}

  async fetchHint(
    errorCode: string | undefined,
    machine: KnowledgeMachine | null | undefined,
  ): Promise<string> {
    if (!errorCode || !machine?.companyId) return '';

    const candidates = await this.prisma.knowledgeBase.findMany({
      where: cardCandidatesWhere(errorCode, machine.companyId, machine),
      orderBy: { createdAt: 'asc' },
    });
    const knowledge = pickCard(candidates, machine);
    if (!knowledge) return '';

    return ` | Solution connue: ${knowledge.solutions[0] || 'voir fiche'}`;
  }
}
