import type { CacheService } from './cache.service';

/**
 * Cache inerte pour les tests unitaires d'un service : chaque lecture appelle
 * le chargeur, rien n'est retenu. Le service se teste ainsi comme avant le
 * cache ; le cache, lui, a son propre spec.
 */
export const passThroughCache = {
  get: () => Promise.resolve(undefined),
  mget: (keys: string[]) => Promise.resolve(keys.map(() => undefined)),
  set: () => Promise.resolve(),
  del: () => Promise.resolve(),
  wrap: <T>(_key: string, _ttl: number, loader: () => Promise<T>) => loader(),
  clearMemory: () => undefined,
} as unknown as CacheService;
