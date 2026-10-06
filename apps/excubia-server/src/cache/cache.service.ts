import { Inject, Injectable, Logger } from '@nestjs/common';
import { REDIS_CLIENT, type RedisClient } from '../redis/redis.module';

/** Borne du repli en memoire : un cache local ne doit pas croitre sans fin. */
const MAX_MEMORY_KEYS = 10_000;

/**
 * Cache cle/valeur a expiration, Redis si configure, memoire sinon.
 *
 * Deux regles :
 *
 *   - FAIL-OPEN. Une panne Redis se journalise et l'appel retombe sur la
 *     source (la base). Un cache indisponible rend l'API plus lente, jamais
 *     en erreur.
 *   - Les valeurs sont stockees en JSON, y compris en memoire. Un `Date`
 *     revient donc en chaine, exactement comme dans la reponse HTTP : on ne
 *     met en cache que ce qui part tel quel vers le client, ou des objets sans
 *     date. La serialisation en memoire evite aussi qu'un appelant modifie par
 *     reference l'objet qu'un autre recevra.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly memory = new Map<
    string,
    { value: string; expiresAt: number }
  >();

  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.getRaw(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  /** Plusieurs cles en un aller-retour. L'ordre du resultat suit celui des cles. */
  async mget<T>(keys: string[]): Promise<(T | undefined)[]> {
    if (keys.length === 0) return [];
    if (this.redis) {
      try {
        const values = await this.redis.mget(...keys);
        return values.map((v) =>
          v === null ? undefined : (JSON.parse(v) as T),
        );
      } catch (err) {
        this.warn('mget', err);
        return keys.map(() => undefined);
      }
    }
    return Promise.all(keys.map((k) => this.get<T>(k)));
  }

  async set(key: string, value: unknown, ttlSec: number): Promise<void> {
    if (ttlSec <= 0) return;
    const raw = JSON.stringify(value);
    if (this.redis) {
      try {
        await this.redis.set(key, raw, 'EX', ttlSec);
      } catch (err) {
        this.warn('set', err);
      }
      return;
    }
    if (this.memory.size >= MAX_MEMORY_KEYS) this.evictMemory();
    this.memory.set(key, { value: raw, expiresAt: Date.now() + ttlSec * 1000 });
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    // La memoire est toujours purgee, meme avec Redis : rien n'y est ecrit
    // dans ce cas, mais une invalidation doit rester vraie quoi qu'il arrive.
    for (const key of keys) this.memory.delete(key);
    if (!this.redis) return;
    try {
      await this.redis.del(...keys);
    } catch (err) {
      // Une invalidation perdue laisse une valeur perimee jusqu'a son TTL :
      // c'est la borne haute du defaut, et elle merite un journal visible.
      this.logger.error(
        `Invalidation impossible (${keys.join(', ')}) : ${(err as Error).message}`,
      );
    }
  }

  /**
   * Lit la cle ; a defaut, calcule, stocke et renvoie. Le chargeur est appele
   * aussi quand le cache est en panne — c'est le fail-open.
   */
  async wrap<T>(
    key: string,
    ttlSec: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await loader();
    await this.set(key, value, ttlSec);
    return value;
  }

  /** Tests seulement : vide le repli en memoire. */
  clearMemory(): void {
    this.memory.clear();
  }

  private async getRaw(key: string): Promise<string | undefined> {
    if (this.redis) {
      try {
        return (await this.redis.get(key)) ?? undefined;
      } catch (err) {
        this.warn('get', err);
        return undefined;
      }
    }
    const entry = this.memory.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.memory.delete(key);
      return undefined;
    }
    return entry.value;
  }

  private evictMemory() {
    const now = Date.now();
    for (const [key, entry] of this.memory) {
      if (entry.expiresAt <= now) this.memory.delete(key);
    }
    if (this.memory.size >= MAX_MEMORY_KEYS) this.memory.clear();
  }

  private warn(op: string, err: unknown) {
    this.logger.warn(
      `Cache ${op} en echec, repli sur la source : ${(err as Error).message}`,
    );
  }
}
