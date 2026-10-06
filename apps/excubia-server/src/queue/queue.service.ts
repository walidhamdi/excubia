import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import type { AppConfig } from '../config/configuration';

export type JobHandler<T> = (data: T) => Promise<void>;

export interface EnqueueOptions {
  /**
   * Identifiant METIER du travail. Un second `add` avec le meme identifiant,
   * tant que le premier existe (en attente, en cours, echoue ou termine depuis
   * moins de 24 h), est ignore : c'est ce qui rend l'envoi idempotent entre
   * replicas et entre passages. Jamais de `:` — BullMQ le refuse.
   */
  jobId?: string;
  /** Tentatives au total, premiere comprise. */
  attempts?: number;
  /** Premier delai de reessai ; il double a chaque echec. */
  backoffMs?: number;
}

/** Combien de temps un travail termine garde son identifiant (dedoublonnage). */
const KEEP_COMPLETED_SEC = 24 * 3600;
/** Un travail definitivement echoue reste inspectable une semaine. */
const KEEP_FAILED_SEC = 7 * 24 * 3600;

/**
 * Files de travaux, BullMQ si `QUEUE_REDIS_URL` est pose, EN LIGNE sinon.
 *
 * ═══ LE MODE EN LIGNE N'EST PAS UN MODE DEGRADE CACHE ═══
 *
 * Sans Redis de files, `add` execute le travail tout de suite et l'ATTEND,
 * erreurs journalisees : exactement le comportement d'avant les files. Le dev,
 * la CI et les e2e tournent ainsi sans rien de plus, et une instance unique
 * n'a besoin de rien.
 *
 * ═══ CE QUE LA FILE APPORTE ═══
 *
 *   - REESSAIS : une erreur passagere (base, reseau) ne perd plus un ordre de
 *     reparation ou une notification ; le travail repart avec un delai qui
 *     double.
 *   - UNICITE : l'identifiant metier empeche deux replicas (ou deux passages)
 *     d'envoyer la meme chose deux fois.
 *   - TRAVAUX PERIODIQUES UNIQUES : `every` ne declenche qu'UNE execution par
 *     echeance pour tout le cluster, la ou un `@Cron` tourne sur chaque replica.
 *
 * FAIL-OPEN A L'AJOUT. Si le Redis de files est injoignable au moment d'un
 * `add`, le travail s'execute en ligne plutot que d'attendre : la file
 * ajoutee est pour les reessais, pas une nouvelle facon d'echouer. La
 * connexion de l'emetteur n'a donc PAS de file hors-ligne — sans quoi `add`
 * attendrait le retour de Redis, et la trame MQTT avec lui.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly connection?: ConnectionOptions;
  private readonly prefix: string;
  private readonly handlers = new Map<string, JobHandler<unknown>>();
  private readonly queues = new Map<string, Queue>();
  private readonly workers: Worker[] = [];

  constructor(config: ConfigService<AppConfig, true>) {
    const { redisUrl, prefix } = config.get('queue', { infer: true });
    this.prefix = prefix;
    if (redisUrl) {
      this.connection = connectionFromUrl(redisUrl);
      this.logger.log(`Files BullMQ actives (prefixe ${prefix})`);
    } else {
      this.logger.log(
        'QUEUE_REDIS_URL absent — travaux executes en ligne, sans reessai',
      );
    }
  }

  /** Vrai quand les travaux passent par BullMQ. */
  get enabled(): boolean {
    return this.connection !== undefined;
  }

  /**
   * Declare le traitement d'une file. A appeler une fois, au demarrage du
   * service qui la possede. Avec BullMQ, demarre un worker sur CE processus :
   * chaque replica traite sa part.
   */
  register<T>(
    name: string,
    handler: JobHandler<T>,
    opts: { concurrency?: number } = {},
  ): void {
    this.handlers.set(name, handler as JobHandler<unknown>);
    if (!this.connection) return;

    const worker = new Worker(name, (job) => handler(job.data as T), {
      connection: this.connection,
      prefix: this.prefix,
      concurrency: opts.concurrency ?? 1,
    });
    worker.on('failed', (job, err) => {
      const attempts = job?.opts.attempts ?? 1;
      const made = job?.attemptsMade ?? 0;
      const final = made >= attempts;
      this.logger[final ? 'error' : 'warn'](
        `[${name}] ${job?.id ?? '?'} — tentative ${made}/${attempts} echouee` +
          `${final ? ' (DEFINITIF)' : ', nouvel essai programme'} : ${err.message}`,
      );
    });
    worker.on('error', (err) =>
      this.logger.warn(`[${name}] worker : ${err.message}`),
    );
    this.workers.push(worker);
  }

  /**
   * Programme un travail. En ligne (ou Redis de files injoignable) : l'execute
   * et l'attend, erreurs journalisees et NON propagees — comme avant.
   */
  async add<T>(
    name: string,
    data: T,
    opts: EnqueueOptions = {},
  ): Promise<void> {
    const handler = this.handlers.get(name);
    if (!handler)
      throw new Error(`File « ${name} » sans traitement enregistre`);

    if (this.connection) {
      try {
        await this.queue(name).add(name, data, {
          ...(opts.jobId ? { jobId: opts.jobId } : {}),
          attempts: opts.attempts ?? 1,
          ...(opts.backoffMs
            ? { backoff: { type: 'exponential', delay: opts.backoffMs } }
            : {}),
          removeOnComplete: { age: KEEP_COMPLETED_SEC },
          removeOnFail: { age: KEEP_FAILED_SEC },
        });
        return;
      } catch (err) {
        this.logger.warn(
          `[${name}] file injoignable (${(err as Error).message}) — execution en ligne`,
        );
      }
    }

    try {
      await handler(data);
    } catch (err) {
      this.logger.error(
        `[${name}] echec (en ligne, sans reessai) : ${(err as Error).message}`,
      );
    }
  }

  /**
   * Travail periodique UNIQUE pour tout le cluster : `handler` est enregistre
   * comme traitement de la file `name`, et une execution est programmee par
   * echeance — une seule, quel que soit le nombre de replicas.
   *
   * Sans BullMQ, ne programme rien : l'appelant garde alors son `@Cron`,
   * gate par `enabled`, qui tourne sur son seul processus.
   *
   * `pattern` : une expression cron a SIX champs (secondes comprises), lue
   * dans le fuseau du serveur — comme `@Cron`. BullMQ compterait en UTC, et
   * la purge « a 3 h » glisserait d'une ou deux heures.
   */
  async schedule(
    name: string,
    handler: () => Promise<void>,
    repeat: { every: number } | { pattern: string },
  ): Promise<void> {
    this.register(name, handler);
    if (!this.connection) return;
    await this.queue(name).upsertJobScheduler(
      name,
      'pattern' in repeat
        ? {
            pattern: repeat.pattern,
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }
        : { every: repeat.every },
      {
        name,
        data: {},
        opts: { removeOnComplete: true, removeOnFail: { count: 100 } },
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      this.workers.map((w) => w.close().catch(() => undefined)),
    );
    await Promise.all(
      [...this.queues.values()].map((q) => q.close().catch(() => undefined)),
    );
  }

  private queue(name: string): Queue {
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, {
        // Emetteur SANS file hors-ligne : voir « fail-open a l'ajout ».
        connection: {
          ...this.connection,
          enableOfflineQueue: false,
        } as ConnectionOptions,
        prefix: this.prefix,
      });
      queue.on('error', (err) =>
        this.logger.warn(`[${name}] file : ${err.message}`),
      );
      this.queues.set(name, queue);
    }
    return queue;
  }
}

/** `redis://user:pass@host:port/db` → options ioredis. `rediss://` active TLS. */
export function connectionFromUrl(url: string): ConnectionOptions {
  const u = new URL(url);
  const db =
    u.pathname.length > 1 ? parseInt(u.pathname.slice(1), 10) : undefined;
  return {
    host: u.hostname,
    port: u.port ? parseInt(u.port, 10) : 6379,
    ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
    ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    ...(db !== undefined && !Number.isNaN(db) ? { db } : {}),
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
    // Exige par BullMQ pour les connexions bloquantes des workers.
    maxRetriesPerRequest: null,
  };
}
