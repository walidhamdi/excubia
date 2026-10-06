import { Logger, OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import type { RedisClient } from './redis.module';

type Record_ = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/**
 * Compteurs du plafond de debit : Redis si configure, memoire sinon.
 *
 * Avec Redis, tous les replicas partagent le meme compteur par IP. Sans lui,
 * chaque instance compte seule — le plafond reel est multiplie par le nombre
 * d'instances.
 *
 * FAIL-OPEN vers la memoire, pas vers « aucune limite » : Redis en panne, le
 * `ThrottlerGuard` ne doit ni renvoyer 500 (il est le PREMIER guard global,
 * toute l'API tomberait) ni cesser de limiter. Il retombe sur un compteur
 * local, moins precis mais toujours actif.
 */
export class ResilientThrottlerStorage
  implements ThrottlerStorage, OnApplicationShutdown
{
  private readonly logger = new Logger(ResilientThrottlerStorage.name);
  private readonly memory = new ThrottlerStorageService();
  private readonly redis?: ThrottlerStorageRedisService;

  constructor(client: RedisClient) {
    if (client) this.redis = new ThrottlerStorageRedisService(client);
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<Record_> {
    if (this.redis) {
      try {
        return await this.redis.increment(
          key,
          ttl,
          limit,
          blockDuration,
          throttlerName,
        );
      } catch (err) {
        this.logger.warn(
          `Plafond de debit en memoire (Redis : ${(err as Error).message})`,
        );
      }
    }
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  onApplicationShutdown() {
    this.memory.onApplicationShutdown();
  }
}
