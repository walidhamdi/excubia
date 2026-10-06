import { ConfigService } from '@nestjs/config';
import { connectionFromUrl, QueueService } from './queue.service';

const service = (redisUrl?: string, prefix = 'test') =>
  new QueueService(new ConfigService({ queue: { redisUrl, prefix } }) as never);

/** Attend une condition, sans `sleep` fixe : BullMQ traite de maniere asynchrone. */
const until = async (cond: () => boolean, timeoutMs = 10_000) => {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error('delai depasse');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('QueueService — sans Redis de files : EN LIGNE', () => {
  it('execute le travail tout de suite et l attend', async () => {
    const q = service();
    const seen: number[] = [];
    q.register<{ n: number }>('t', ({ n }) => {
      seen.push(n);
      return Promise.resolve();
    });
    await q.add('t', { n: 1 });
    expect(seen).toEqual([1]);
    expect(q.enabled).toBe(false);
  });

  it('une erreur est journalisee, jamais propagee — comme avant les files', async () => {
    const q = service();
    q.register('t', () => Promise.reject(new Error('boom')));
    await expect(q.add('t', {})).resolves.toBeUndefined();
  });

  it('refuse une file sans traitement enregistre', async () => {
    await expect(service().add('inconnue', {})).rejects.toThrow(
      'sans traitement',
    );
  });

  it('schedule ne programme rien : l appelant garde son @Cron', async () => {
    const run = jest.fn(() => Promise.resolve());
    await service().schedule('t', run, { every: 1000 });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('connectionFromUrl', () => {
  it('lit hote, port, identifiants, base et TLS', () => {
    expect(connectionFromUrl('rediss://u:p%40ss@h.example:6390/3')).toEqual({
      host: 'h.example',
      port: 6390,
      username: 'u',
      password: 'p@ss',
      db: 3,
      tls: {},
      maxRetriesPerRequest: null,
    });
    expect(connectionFromUrl('redis://localhost')).toEqual({
      host: 'localhost',
      port: 6379,
      maxRetriesPerRequest: null,
    });
  });
});

/** BullMQ reel : ne tourne que si `QUEUE_REDIS_URL_TEST` pointe une instance JETABLE. */
(process.env.QUEUE_REDIS_URL_TEST ? describe : describe.skip)(
  'QueueService — BullMQ',
  () => {
    const url = process.env.QUEUE_REDIS_URL_TEST!;
    // Un prefixe par execution : aucun travail d'un passage precedent.
    const prefix = `test${process.pid}${Date.now()}`;
    const opened: QueueService[] = [];
    const make = () => {
      const q = service(url, prefix);
      opened.push(q);
      return q;
    };

    afterAll(async () => {
      await Promise.all(opened.map((q) => q.onModuleDestroy()));
    });

    it('REESSAIE un travail qui echoue, jusqu au succes', async () => {
      const q = make();
      let calls = 0;
      q.register('retry', () => {
        calls++;
        if (calls < 3) return Promise.reject(new Error(`echec ${calls}`));
        return Promise.resolve();
      });
      await q.add('retry', {}, { attempts: 5, backoffMs: 50 });
      await until(() => calls === 3);
      expect(calls).toBe(3);
    });

    it('un meme identifiant n est execute qu UNE fois', async () => {
      const q = make();
      let calls = 0;
      q.register('dedup', () => {
        calls++;
        return Promise.resolve();
      });
      await q.add('dedup', {}, { jobId: 'ordre-1__niveau-1' });
      await q.add('dedup', {}, { jobId: 'ordre-1__niveau-1' });
      await until(() => calls >= 1);
      await new Promise((r) => setTimeout(r, 300));
      expect(calls).toBe(1);
    });

    it('schedule : UNE execution par echeance pour deux replicas', async () => {
      // Deux « replicas » sur la meme file periodique.
      const a = make();
      const b = make();
      const runs: string[] = [];
      const run = (who: string) => () => {
        runs.push(who);
        return Promise.resolve();
      };
      await a.schedule('sweep', run('a'), { every: 500 });
      await b.schedule('sweep', run('b'), { every: 500 });
      await new Promise((r) => setTimeout(r, 1_800));
      // ~3 echeances en 1,8 s. Avec un @Cron par replica il y en aurait ~6.
      expect(runs.length).toBeGreaterThanOrEqual(2);
      expect(runs.length).toBeLessThanOrEqual(4);
    });
  },
);
