import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../validation/push.service';

/**
 * Livraison REELLE des notifications d'escalade.
 *
 * Le moteur existait deja — `EscalationCronService` fait monter les niveaux
 * toutes les 30 s et cree une `EscalationNotification` par (personne, canal).
 * Mais cette ligne en base etait le point final : le code portait
 * `// TODO: Envoyer la vraie notification (push, sms, email)`, et personne
 * n'etait jamais prevenu. Une echelle d'escalade qui grimpe sans que le
 * telephone sonne n'escalade rien.
 *
 * Ce service est le maillon manquant, et RIEN D'AUTRE : il ne decide ni qui
 * notifier, ni quand — cela reste au cron et aux regles. Il transporte.
 *
 * ═══ POURQUOI LE PUSH N'EST PAS SOUMIS A `NOTIFICATIONS_ENABLED` ═══
 *
 * Ce drapeau a ete pose pour couper le SPAM de diffusion — « Jetson hors
 * ligne » reemis toutes les 30 s a tout le dashboard. Une escalade n'est pas
 * de la diffusion : elle vise nommement les personnes d'un niveau, sur un fait
 * qui les concerne, et c'est precisement ce qu'on leur demande de recevoir.
 *
 * La distinction est appliquee, pas contournee : l'emission WebSocket
 * `escalation:triggered` — un bandeau pour TOUT le monde — reste gatee par le
 * drapeau, dans `events.gateway.ts`. On livre a ceux qui doivent agir, on ne
 * rallume pas le bandeau.
 */
@Injectable()
export class EscalationDeliveryService {
  private readonly logger = new Logger(EscalationDeliveryService.name);

  constructor(
    // Client BRUT : le cron tourne hors de toute requete, il n'existe aucun
    // contexte tenant. Le scoping est porte par la regle, deja bornee societe.
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /**
   * Previent les destinataires d'un niveau qui vient d'etre declenche.
   *
   * `userIds` est DEDUPLIQUE : le cron cree une ligne par (personne, canal),
   * donc une personne joignable par push ET par SMS apparait deux fois. Lui
   * envoyer deux notifications identiques ne la previendrait pas deux fois
   * mieux — cela lui apprendrait a les ignorer.
   */
  async deliver(input: {
    ticketId: string;
    machineName: string;
    levelNumber: number;
    userIds: string[];
    description?: string | null;
  }): Promise<{ notified: number }> {
    const recipients = [...new Set(input.userIds)];
    if (recipients.length === 0) {
      // Un niveau sans personne est une echelle qui s'arrete la sans le dire.
      // Le signaler vaut mieux que de le taire : c'est un defaut de
      // configuration, pas un etat normal.
      this.logger.warn(
        `Escalade niveau ${input.levelNumber} sur ${input.machineName} : AUCUN destinataire configure`,
      );
      return { notified: 0 };
    }

    await this.push.send(recipients, {
      title: `Niveau ${input.levelNumber} — ${input.machineName}`,
      body: input.description?.slice(0, 120) || 'Intervention requise.',
      data: { repairOrderId: input.ticketId, escalationLevel: input.levelNumber },
    });

    this.logger.log(
      `[ESCALADE] Niveau ${input.levelNumber} · ${input.machineName} · ${recipients.length} destinataire(s) notifie(s)`,
    );
    return { notified: recipients.length };
  }

  /**
   * Marque une notification comme prise en compte.
   *
   * `responded` / `respondedAt` existaient depuis l'origine et n'etaient
   * ECRITES NULLE PART — deux colonnes qui promettaient un accuse de reception
   * que rien ne remplissait. Elles disent desormais quelque chose.
   *
   * On marque TOUTES les notifications ouvertes de l'ordre, pas seulement
   * celles du niveau courant : quand quelqu'un prend l'intervention en charge,
   * les personnes des niveaux inferieurs n'ont plus rien a faire non plus.
   */
  async acknowledge(ticketId: string, userId: string): Promise<{ acknowledged: number }> {
    const { count } = await this.prisma.escalationNotification.updateMany({
      where: { ticketId, responded: false },
      data: { responded: true, respondedAt: new Date() },
    });
    if (count > 0) {
      this.logger.log(
        `[ESCALADE] Ordre ${ticketId.slice(0, 8)} pris en charge par ${userId.slice(0, 8)} — ${count} notification(s) closes`,
      );
    }
    return { acknowledged: count };
  }
}
