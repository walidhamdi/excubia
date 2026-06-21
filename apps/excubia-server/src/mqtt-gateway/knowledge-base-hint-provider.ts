import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Looks up the KnowledgeBase entry for an errorCode and, when one exists,
 * returns the formatted "Solution connue: …" suffix that gets appended to the
 * ticket description AND increments the occurrence counter on the KB row.
 *
 * Extracted from MqttGatewayService verbatim (mqtt-gateway.service.ts:362-376).
 * Behavior preserved 100% — the read + counter increment happen on every call,
 * and the empty-string return when no KB row exists is unchanged.
 */
@Injectable()
export class KnowledgeBaseHintProvider {
  constructor(private prisma: PrismaService) {}

  async fetchHint(errorCode: string | undefined): Promise<string> {
    if (!errorCode) return '';

    const knowledge = await this.prisma.knowledgeBase.findFirst({
      where: { errorCode },
    });

    if (!knowledge) return '';

    // Incrémenter le compteur d'occurrences
    await this.prisma.knowledgeBase.update({
      where: { id: knowledge.id },
      data: { occurrences: { increment: 1 } },
    });

    return ` | Solution connue: ${knowledge.solutions[0] || 'voir fiche'}`;
  }
}
