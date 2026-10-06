import Redis from 'ioredis';
import {
  IngestTargetCache,
  type IngestTarget,
} from './ingest-target-cache.service';
import { InvalidationBus } from '../redis/invalidation-bus';

const target = (sleepMode = false): IngestTarget => ({
  machine: {
    id: 'm1',
    companyId: 'c1',
    name: 'Presse 1',
    learningMode: 'ACTIVE',
    sleepMode,
  },
  jetsonId: 'j1',
});

describe('IngestTargetCache', () => {
  let cache: IngestTargetCache;

  beforeEach(() => {
    cache = new IngestTargetCache(new InvalidationBus(null));
  });

  afterEach(() => jest.useRealTimers());

  it('une trame repetee ne relit pas la base', async () => {
    const loader = jest.fn().mockResolvedValue(target());
    await cache.resolve('JTS-1', loader);
    await cache.resolve('JTS-1', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('retient aussi un emetteur INCONNU', async () => {
    // Il repete sa trame toutes les 2 s : c'est lui qui paie le `contains`.
    const loader = jest
      .fn()
      .mockResolvedValue({ machine: null, jetsonId: null });
    await cache.resolve('inconnu', loader);
    await cache.resolve('inconnu', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('invalidateAll : une machine endormie est vue endormie a la trame suivante', async () => {
    await cache.resolve('JTS-1', () => Promise.resolve(target(false)));
    await cache.invalidateAll();
    const after = await cache.resolve('JTS-1', () =>
      Promise.resolve(target(true)),
    );
    expect(after.machine!.sleepMode).toBe(true);
  });

  it('une lecture commencee AVANT une invalidation ne reinstalle pas sa valeur', async () => {
    let release!: (t: IngestTarget) => void;
    const slow = new Promise<IngestTarget>((r) => (release = r));
    const inflight = cache.resolve('JTS-1', () => slow);

    await cache.invalidateAll(); // l'ecriture arrive pendant la lecture
    release(target(false)); // la lecture rend l'etat d'AVANT l'ecriture
    await inflight;

    const loader = jest.fn().mockResolvedValue(target(true));
    await cache.resolve('JTS-1', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('expire apres 60 s, filet des ecritures faites hors API', async () => {
    jest.useFakeTimers({ now: 1_700_000_000_000 });
    const loader = jest.fn().mockResolvedValue(target());
    await cache.resolve('JTS-1', loader);
    jest.setSystemTime(1_700_000_059_000);
    await cache.resolve('JTS-1', loader);
    expect(loader).toHaveBeenCalledTimes(1);
    jest.setSystemTime(1_700_000_061_000);
    await cache.resolve('JTS-1', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('une erreur du chargeur remonte et ne laisse rien en cache', async () => {
    await expect(
      cache.resolve('JTS-1', () => Promise.reject(new Error('db down'))),
    ).rejects.toThrow('db down');
    const loader = jest.fn().mockResolvedValue(target());
    await cache.resolve('JTS-1', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

/**
 * Deux processus : l'API qui ecrit, l'ingestion qui lit. L'invalidation doit
 * traverser. Ne tourne que si `REDIS_URL_TEST` pointe vers une instance jetable.
 */
(process.env.REDIS_URL_TEST ? describe : describe.skip)(
  'IngestTargetCache — diffusion Redis',
  () => {
    const prefix = `test-ingest-${process.pid}:`;
    let a: Redis, b: Redis;
    let busA: InvalidationBus, busB: InvalidationBus;
    let api: IngestTargetCache, ingest: IngestTargetCache;

    beforeEach(async () => {
      // Deux processus : chacun son client Redis, donc son bus.
      a = new Redis(process.env.REDIS_URL_TEST!, { keyPrefix: prefix });
      b = new Redis(process.env.REDIS_URL_TEST!, { keyPrefix: prefix });
      busA = new InvalidationBus(a);
      busB = new InvalidationBus(b);
      await busA.onModuleInit();
      await busB.onModuleInit();
      api = new IngestTargetCache(busA);
      ingest = new IngestTargetCache(busB);
    });

    afterEach(async () => {
      await busA.onModuleDestroy();
      await busB.onModuleDestroy();
      await a.quit();
      await b.quit();
    });

    it('une ecriture sur un replica vide la table du processus qui ingere', async () => {
      await ingest.resolve('JTS-1', () => Promise.resolve(target(false)));
      await api.invalidateAll();
      // Le message pub/sub est asynchrone : on lui laisse le temps d'arriver.
      await new Promise((r) => setTimeout(r, 100));
      const after = await ingest.resolve('JTS-1', () =>
        Promise.resolve(target(true)),
      );
      expect(after.machine!.sleepMode).toBe(true);
    });
  },
);
