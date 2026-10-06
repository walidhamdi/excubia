import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Notifications push vers l'application mobile (Expo).
 *
 * POURQUOI AUCUNE DEPENDANCE. `expo-server-sdk` n'est PAS ajoute : l'API push
 * d'Expo est un simple POST JSON sur `https://exp.host/--/api/v2/push/send`.
 * Le SDK n'apporte que du regroupement par lots et de la validation de format
 * — trente lignes ici, contre une dependance de plus a suivre. Cote mobile,
 * `expo-notifications` est deja installe : c'est lui qui produit le jeton.
 *
 * LE PUSH N'EST PAS LE CANAL DE VERITE. Il se perd — telephone eteint,
 * notifications refusees, economie de batterie, jeton perime. Aucune demande
 * ne doit dependre de lui : la file `PENDING` en base est relue a chaque
 * ouverture de l'application. Le push ne fait qu'eviter l'attente.
 *
 * C'est pourquoi TOUTE erreur ici est journalisee, jamais propagee : un push
 * qui echoue ne doit pas empecher la creation de la demande.
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepte 100 messages par requete. */
const BATCH_SIZE = 100;

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Canal Android (son, importance). Cree par l'application mobile. */
  channelId?: string;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Envoie a tous les appareils enregistres de ces comptes (`PushToken`,
   * alimente par `POST /push/tokens` a la connexion mobile). Un compte sans
   * appareil est journalise, pas tu : l'absence doit se voir.
   */
  async send(
    userIds: string[],
    message: PushMessage,
  ): Promise<{ sent: number; failed: number }> {
    if (userIds.length === 0) return { sent: 0, failed: 0 };

    const tokens = await this.tokensFor(userIds);
    if (tokens.length === 0) {
      this.logger.log(
        `Push non envoye (aucun appareil enregistre) — ${userIds.length} destinataire(s) : « ${message.title} »`,
      );
      return { sent: 0, failed: 0 };
    }

    // `failed` est RENDU, pas leve : cette methode ne propage toujours rien
    // (la demande de validation ne doit pas echouer pour un push). C'est
    // l'appelant qui decide s'il veut reessayer — la livraison d'escalade,
    // elle, le veut.
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
      const batch = tokens.slice(i, i + BATCH_SIZE).map((to) => ({
        to,
        title: message.title,
        body: message.body,
        data: message.data,
        sound: 'default' as const,
        priority: 'high' as const,
        ...(message.channelId ? { channelId: message.channelId } : {}),
      }));
      try {
        const res = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(batch),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const tickets: ExpoTicket[] = ((await res.json()) as { data?: ExpoTicket[] }).data ?? [];
        const dead: string[] = [];
        tickets.forEach((t, k) => {
          if (t.status === 'ok') return sent++;
          failed++;
          if (t.details?.error === 'DeviceNotRegistered') dead.push(batch[k].to);
          else this.logger.warn(`Push refuse par Expo : ${t.message ?? t.details?.error}`);
        });
        // L'application a ete desinstallee ou le jeton a tourne : le garder
        // ferait echouer chaque envoi suivant.
        if (dead.length) await this.prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
      } catch (err) {
        // Journalise et continue : le lot suivant n'a pas a payer l'echec de
        // celui-ci, et la file en base reste la garantie.
        this.logger.warn(`Envoi push echoue (${batch.length} appareils) : ${(err as Error).message}`);
        failed += batch.length;
      }
    }
    return { sent, failed };
  }

  /** Jetons d'appareil des comptes vises. */
  private async tokensFor(userIds: string[]): Promise<string[]> {
    const rows = await this.prisma.pushToken.findMany({
      where: { userId: { in: userIds } },
      select: { token: true },
    });
    return rows.map((r) => r.token);
  }

  /**
   * Enregistre l'appareil d'un compte. Un jeton appartient au DERNIER compte
   * connecte sur l'appareil : un telephone partage entre deux equipes ne doit
   * pas sonner pour celui qui est parti.
   */
  async register(userId: string, token: string, platform: string) {
    await this.prisma.pushToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, lastSeenAt: new Date() },
    });
    return { ok: true };
  }

  /** Deconnexion : l'appareil ne recoit plus rien pour ce compte. */
  async unregister(userId: string, token: string) {
    const { count } = await this.prisma.pushToken.deleteMany({ where: { token, userId } });
    return { removed: count };
  }
}
