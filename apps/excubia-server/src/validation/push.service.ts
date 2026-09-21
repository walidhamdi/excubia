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
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Envoie a tous les appareils enregistres de ces comptes.
   *
   * ETAT ACTUEL : aucun jeton n'est encore stocke — l'enregistrement des
   * appareils est un lot a part (il demande une colonne `pushToken` et un
   * endpoint d'enregistrement). Cette methode est donc un NO-OP VISIBLE, pas
   * un stub silencieux : elle journalise ce qu'elle aurait envoye, de sorte
   * que la chaine se teste de bout en bout et que l'absence se voie.
   */
  async send(userIds: string[], message: PushMessage): Promise<{ sent: number }> {
    if (userIds.length === 0) return { sent: 0 };

    const tokens = await this.tokensFor(userIds);
    if (tokens.length === 0) {
      // TODO(lot enregistrement appareils) : stocker `User.pushToken` a la
      // connexion mobile, puis retirer cette branche.
      this.logger.log(
        `Push non envoye (aucun appareil enregistre) — ${userIds.length} destinataire(s) : « ${message.title} »`,
      );
      return { sent: 0 };
    }

    let sent = 0;
    for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
      const batch = tokens.slice(i, i + BATCH_SIZE).map((to) => ({
        to,
        title: message.title,
        body: message.body,
        data: message.data,
        sound: 'default' as const,
        priority: 'high' as const,
      }));
      try {
        const res = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(batch),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        sent += batch.length;
      } catch (err) {
        // Journalise et continue : le lot suivant n'a pas a payer l'echec de
        // celui-ci, et la file en base reste la garantie.
        this.logger.warn(`Envoi push echoue (${batch.length} appareils) : ${(err as Error).message}`);
      }
    }
    return { sent };
  }

  /**
   * Jetons d'appareil des comptes vises.
   *
   * Retourne vide tant que le lot d'enregistrement n'existe pas. Isole ici
   * pour que ce lot-la n'ait qu'une methode a remplir.
   */
  private async tokensFor(_userIds: string[]): Promise<string[]> {
    return [];
  }
}
