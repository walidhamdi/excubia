import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import { REDIS_CLIENT, type RedisClient } from './redis.tokens';

/**
 * Les sujets diffuses. Fermes : un nom mal orthographie serait un message
 * que personne n'ecoute, sans erreur.
 */
export type BusTopic =
  /** Vider la table de resolution de l'ingestion MQTT. */
  | 'ingest-targets'
  /** Une baseline ML a ete gelee de nouveau : `{ machineId }`. */
  | 'ml-baseline'
  /** Une machine a ete supprimee : `{ machineId }`. */
  | 'machine-deleted';

type Handler = (payload: Record<string, unknown>) => void;

const CHANNEL = 'bus';

/**
 * Diffusion d'invalidations entre processus.
 *
 * Le probleme qu'il regle : un etat en MEMOIRE (caches, registres) est tenu
 * par le processus qui ingere, alors que l'ecriture qui le rend perime arrive
 * souvent par l'API — donc, avec plusieurs replicas, sur un AUTRE processus.
 * Sans diffusion, l'invalidation ne vide que la memoire de celui qui ecrit.
 *
 * TOUJOURS livre localement, tout de suite. Redis (pub/sub, sur l'instance du
 * cache) n'ajoute que la livraison aux autres processus ; sans lui, le bus est
 * un simple repartiteur local — ce qui suffit a une instance unique.
 *
 * Un processus ignore ses propres messages revenus par Redis : ils ont deja
 * ete livres localement. Et a chaque (re)connexion de l'abonne, les ecouteurs
 * recoivent `resync` : des messages ont pu etre perdus pendant la coupure, et
 * un cache ne peut repartir juste qu'en se vidant.
 *
 * Pub/sub ne stocke rien : aucun conflit avec l'eviction du cache.
 */
@Injectable()
export class InvalidationBus implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InvalidationBus.name);
  private readonly instance = randomUUID();
  private readonly handlers = new Map<BusTopic, Set<Handler>>();
  private readonly resyncHandlers = new Set<() => void>();
  private subscriber?: Redis;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  private get channel() {
    // ioredis prefixe les CLES, pas les canaux.
    return `${this.redis?.options.keyPrefix ?? ''}${CHANNEL}`;
  }

  async onModuleInit() {
    if (!this.redis) return;
    // Connexion dediee (un client abonne ne fait rien d'autre), file
    // hors-ligne ACTIVE : l'abonnement doit survivre a un Redis pas encore
    // pret, et ioredis le rejoue a chaque reconnexion.
    this.subscriber = this.redis.duplicate({ enableOfflineQueue: true });
    this.subscriber.on('error', () => undefined); // journalise par le client principal
    this.subscriber.on('message', (_channel, raw) => this.receive(raw));
    this.subscriber.on('ready', () => {
      for (const resync of this.resyncHandlers) resync();
    });
    await this.subscriber.subscribe(this.channel).catch((err: Error) => {
      this.logger.warn(`Abonnement au bus impossible : ${err.message}`);
    });
  }

  async onModuleDestroy() {
    await this.subscriber?.quit().catch(() => undefined);
  }

  on(topic: BusTopic, handler: Handler): void {
    let set = this.handlers.get(topic);
    if (!set) {
      set = new Set();
      this.handlers.set(topic, set);
    }
    set.add(handler);
  }

  /** Appele quand des messages ont pu etre perdus : l'ecouteur doit se vider. */
  onResync(handler: () => void): void {
    this.resyncHandlers.add(handler);
  }

  /**
   * Livre ici, puis diffuse. Ne leve jamais : une diffusion perdue laisse les
   * autres processus perimes jusqu'au TTL de leur cache — la borne du defaut.
   */
  async publish(
    topic: BusTopic,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    this.deliver(topic, payload);
    if (!this.redis) return;
    try {
      await this.redis.publish(
        this.channel,
        JSON.stringify({ from: this.instance, topic, payload }),
      );
    } catch (err) {
      this.logger.warn(
        `Diffusion « ${topic} » perdue : ${(err as Error).message}`,
      );
    }
  }

  private receive(raw: string) {
    try {
      const msg = JSON.parse(raw) as {
        from: string;
        topic: BusTopic;
        payload: Record<string, unknown>;
      };
      if (msg.from === this.instance) return;
      this.deliver(msg.topic, msg.payload ?? {});
    } catch {
      // Message illisible : rien a invalider de sur, on l'ignore.
    }
  }

  private deliver(topic: BusTopic, payload: Record<string, unknown>) {
    for (const handler of this.handlers.get(topic) ?? []) {
      try {
        handler(payload);
      } catch (err) {
        this.logger.error(
          `Ecouteur « ${topic} » en echec : ${(err as Error).message}`,
        );
      }
    }
  }
}
