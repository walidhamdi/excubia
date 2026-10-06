import type Redis from 'ioredis';

/**
 * Client Redis partage, ou `null` (Redis optionnel — voir `redis.module.ts`).
 *
 * Dans son propre fichier : `redis.module.ts` fournit aussi des services qui
 * injectent ce jeton, et un import circulaire le rendrait `undefined` au
 * moment ou le decorateur `@Inject` est evalue.
 */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

export type RedisClient = Redis | null;
