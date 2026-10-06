import Redis from 'ioredis';
import { CacheService } from './cache.service';

/**
 * Memes attentes pour les deux stockages. Le backend Redis ne tourne que si
 * `REDIS_URL_TEST` pointe vers une instance jetable.
 */
const backends: [string, () => Redis | null][] = [['memoire', () => null]];
if (process.env.REDIS_URL_TEST) {
  backends.push([
    'redis',
    () =>
      new Redis(process.env.REDIS_URL_TEST!, {
        keyPrefix: `test-cache-${process.pid}:`,
      }),
  ]);
}

describe.each(backends)('CacheService (%s)', (_name, connect) => {
  let redis: Redis | null;
  let cache: CacheService;

  beforeEach(() => {
    redis = connect();
    cache = new CacheService(redis);
  });

  afterEach(async () => {
    await cache.del('k', 'a', 'b');
    await redis?.quit();
  });

  it('rend ce qui a ete stocke, en JSON', async () => {
    await cache.set('k', { n: 1, list: ['x'] }, 60);
    expect(await cache.get('k')).toEqual({ n: 1, list: ['x'] });
  });

  it('del efface la cle', async () => {
    await cache.set('k', 1, 60);
    await cache.del('k');
    expect(await cache.get('k')).toBeUndefined();
  });

  it('mget garde l ordre des cles et signale les absentes', async () => {
    await cache.set('a', 'A', 60);
    expect(await cache.mget(['a', 'b'])).toEqual(['A', undefined]);
  });

  it('wrap appelle le chargeur une seule fois tant que la cle vit', async () => {
    const loader = jest.fn().mockResolvedValue({ v: 42 });
    expect(await cache.wrap('k', 60, loader)).toEqual({ v: 42 });
    expect(await cache.wrap('k', 60, loader)).toEqual({ v: 42 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('un TTL nul ne stocke rien', async () => {
    await cache.set('k', 1, 0);
    expect(await cache.get('k')).toBeUndefined();
  });
});

describe('CacheService (memoire) — expiration', () => {
  afterEach(() => jest.useRealTimers());

  it('oublie la valeur une fois le TTL ecoule', async () => {
    jest.useFakeTimers({ now: 1_700_000_000_000 });
    const cache = new CacheService(null);
    await cache.set('k', 1, 10);
    jest.setSystemTime(1_700_000_009_000);
    expect(await cache.get('k')).toBe(1);
    jest.setSystemTime(1_700_000_011_000);
    expect(await cache.get('k')).toBeUndefined();
  });

  it('rend une COPIE : modifier le resultat ne modifie pas le cache', async () => {
    const cache = new CacheService(null);
    await cache.set('k', { list: [1] }, 60);
    const first = await cache.get<{ list: number[] }>('k');
    first!.list.push(2);
    expect(await cache.get('k')).toEqual({ list: [1] });
  });
});

describe('CacheService — Redis en panne', () => {
  // Un client dont chaque commande echoue : c'est ce que voit le service
  // quand Redis est tombe (enableOfflineQueue: false).
  const broken = new Proxy(
    {},
    { get: () => () => Promise.reject(new Error('ECONNREFUSED')) },
  ) as unknown as Redis;

  it('FAIL-OPEN : wrap retombe sur le chargeur au lieu de lever', async () => {
    const cache = new CacheService(broken);
    const loader = jest.fn().mockResolvedValue('depuis la base');
    await expect(cache.wrap('k', 60, loader)).resolves.toBe('depuis la base');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('get, mget, set et del ne levent pas', async () => {
    const cache = new CacheService(broken);
    await expect(cache.get('k')).resolves.toBeUndefined();
    await expect(cache.mget(['a', 'b'])).resolves.toEqual([
      undefined,
      undefined,
    ]);
    await expect(cache.set('k', 1, 60)).resolves.toBeUndefined();
    await expect(cache.del('k')).resolves.toBeUndefined();
  });
});
