import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../validation/push.service';
import { QueueService } from '../queue/queue.service';

/** File BullMQ des livraisons d'escalade. */
export const ESCALATION_DELIVERY_QUEUE = 'escalation-delivery';

export interface DeliveryInput {
  ticketId: string;
  /** Pour le journal : « Niveau 2 · MA-01 ». */
  label: string;
  userIds: string[];
  title: string;
  body: string;
  data: Record<string, unknown>;
}

/**
 * Reessais d'une livraison : 5 tentatives, 10 s puis 20, 40, 80 s. Au-dela de
 * ~2,5 min, le niveau suivant de l'echelle aura souvent pris le relais — et la
 * notification reste ecrite en base, lisible dans l'application.
 */
const DELIVERY_ATTEMPTS = 5;
const DELIVERY_BACKOFF_MS = 10_000;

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
export class EscalationDeliveryService implements OnModuleInit {
  private readonly logger = new Logger(EscalationDeliveryService.name);

  constructor(
    // Client BRUT : le cron tourne hors de toute requete, il n'existe aucun
    // contexte tenant. Le scoping est porte par la regle, deja bornee societe.
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly queue: QueueService,
  ) {}

  onModuleInit() {
    this.queue.register<DeliveryInput>(
      ESCALATION_DELIVERY_QUEUE,
      async (input) => {
        await this.deliverNow(input);
      },
      { concurrency: 4 },
    );
  }

  /**
   * Programme une livraison.
   *
   * `key` fait l'IDENTIFIANT du travail (niveau + tentative + nature) : une
   * meme alerte d'un meme ordre n'est livree qu'une fois, meme si deux
   * replicas ou deux passages la demandent. Sans file (QUEUE_REDIS_URL
   * absent), livre en ligne et attend, comme avant.
   */
  async deliver(input: DeliveryInput, key: string): Promise<void> {
    await this.queue.add(ESCALATION_DELIVERY_QUEUE, input, {
      jobId: `delivery__${input.ticketId}__${key}`,
      attempts: DELIVERY_ATTEMPTS,
      backoffMs: DELIVERY_BACKOFF_MS,
    });
  }

  /**
   * Previent les destinataires d'un niveau qui vient d'etre declenche.
   *
   * `userIds` est DEDUPLIQUE : une personne presente deux fois dans un niveau
   * ne recoit qu'une notification. La previendre deux fois ne la previendrait
   * pas mieux — cela lui apprendrait a les ignorer.
   */
  async deliverNow(input: DeliveryInput): Promise<{ notified: number }> {
    const recipients = [...new Set(input.userIds)];
    if (recipients.length === 0) {
      // Un niveau sans personne est une echelle qui s'arrete la sans le dire.
      // Le signaler vaut mieux que de le taire : c'est un defaut de
      // configuration, pas un etat normal.
      this.logger.warn(`Escalade ${input.label} : AUCUN destinataire configure`);
      return { notified: 0 };
    }

    const { sent, failed } = await this.push.send(recipients, {
      title: input.title,
      body: input.body,
      data: { repairOrderId: input.ticketId, ...input.data },
      channelId: 'escalation',
    });
    // ECHEC TOTAL seulement : c'est lui qui fait reessayer la file. Un echec
    // PARTIEL n'est pas reessaye — le reessai renverrait aussi aux appareils
    // deja servis, et une personne prevenue deux fois apprend a ignorer.
    if (failed > 0 && sent === 0) {
      throw new Error(`push : ${failed} appareil(s), aucun joint`);
    }

    this.logger.log(
      `[ESCALADE] ${input.label} · ${recipients.length} destinataire(s) notifie(s)`,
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
  async acknowledge(
    ticketId: string,
    userId: string,
  ): Promise<{ acknowledged: number }> {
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
