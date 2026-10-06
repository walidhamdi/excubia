import {
  Global,
  Inject,
  Logger,
  Module,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppConfig } from '../config/configuration';
import { InvalidationBus } from './invalidation-bus';
import { REDIS_CLIENT, type RedisClient } from './redis.tokens';

// Re-exportes : les consommateurs importent depuis ce module.
export { REDIS_CLIENT, type RedisClient };

/**
 * Client Redis partage, ou `null`.
 *
 * Redis est OPTIONNEL. Sans `REDIS_URL`, chaque consommateur (cache, plafond de
 * debit, verrouillage de connexion) retombe sur son stockage en memoire — le
 * comportement d'avant. Le dev, la CI et les e2e tournent donc sans rien de
 * plus ; la production pose `REDIS_URL` pour que plusieurs replicas partagent
 * les memes compteurs.
 */

const logger = new Logger('Redis');

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>): RedisClient => {
        const { url, keyPrefix } = config.get('redis', { infer: true });
        if (!url) {
          logger.log('REDIS_URL absent — cache et compteurs en memoire');
          return null;
        }
        const client = new Redis(url, {
          keyPrefix,
          // Une commande ne doit pas rester en file indefiniment quand Redis
          // est tombe : les appelants retombent sur la base, ils n'attendent pas.
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
        });
        client.on('error', (err) =>
          logger.warn(`Redis indisponible : ${err.message}`),
        );
        client.on('ready', () => logger.log('Redis connecte'));
        return client;
      },
    },
    InvalidationBus,
  ],
  exports: [REDIS_CLIENT, InvalidationBus],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: RedisClient) {}

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
