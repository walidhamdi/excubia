import { ConfigService } from '@nestjs/config';

import type { MlBaselineService } from './ml-baseline.service';
import { MlScoringService } from './ml-scoring.service';
import type { MlWindowVerdict } from './ml-scoring.service';
import type { MlSidecarClient } from './ml-sidecar.client';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Ce que le MODE change, et rien d'autre.
 *
 * Le contrat tient en une phrase : en `shadow` rien ne remonte, donc personne
 * en aval ne peut ouvrir d'ordre meme par erreur ; en `active` un verdict
 * remonte par fenetre scoree — y compris les fenetres CALMES, sans quoi
 * l'episode ne se refermerait jamais et il n'y aurait qu'un seul ordre ML dans
 * toute la vie du processus.
 */
describe('MlScoringService — mode shadow / active', () => {
  const MODEL = 'v2-current-test';

  /** Releves a 2 s couvrant assez de temps pour fermer la fenetre [0, 60]. */
  const frames = (from: number, to: number, value: number) => {
    const out: Array<{ timestamp: number; rms: number }> = [];
    for (let ts = from; ts <= to; ts += 2) out.push({ timestamp: ts, rms: value });
    return out;
  };

  const upserts: any[] = [];

  const build = (mode: 'shadow' | 'active', alert: boolean, failing = false) => {
    upserts.length = 0;

    const prisma = {
      mlWindowScore: {
        // Une fenetre acceptee precedente existe : sans elle `delta_lag1` est
        // indefini et la fenetre partirait en BOOTSTRAP.
        findFirst: async () => ({ mean: 3.2 }),
        upsert: async (args: any) => {
          upserts.push(args.create);
          return {};
        },
      },
    } as unknown as PrismaService;

    const baselines = {
      forMachine: async () => ({ mean: 3.2, std: 1.4 }),
    } as unknown as MlBaselineService;

    const sidecar = {
      modelVersion: async () => MODEL,
      score: async () => {
        if (failing) throw new Error('sidecar injoignable');
        return {
          anomaly_score: alert ? 0.91 : 0.12,
          threshold: 0.7,
          alert,
          model: 'iforest',
          model_version: MODEL,
          sensor: 'CURRENT',
          feature_columns: [],
        };
      },
    } as unknown as MlSidecarClient;

    const config = new ConfigService({ ml: { enabled: true, mode } });

    return new MlScoringService(prisma, baselines, sidecar, config);
  };

  const run = async (service: MlScoringService, value = 4.0) => {
    const machine = { id: 'm1', companyId: 'c1', name: 'MA-SK-02' };
    const verdicts: MlWindowVerdict[] = [];
    for (const frame of frames(0, 72, value)) {
      verdicts.push(...(await service.observeCurrent(machine, frame as any)));
    }
    return verdicts;
  };

  it('en shadow, ne rend AUCUN verdict meme sur une alerte', async () => {
    const service = build('shadow', true);
    await service.onModuleInit();

    expect(await run(service)).toEqual([]);
    // La fenetre est bien enregistree — le mode ne coupe que la remontee.
    expect(upserts.length).toBeGreaterThan(0);
    expect(upserts.every((u) => u.mode === 'SHADOW')).toBe(true);
  });

  it('en active, rend le verdict et estampille la ligne ACTIVE', async () => {
    const service = build('active', true);
    await service.onModuleInit();

    const verdicts = await run(service);
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts[0]).toMatchObject({
      alert: true,
      anomalyScore: 0.91,
      threshold: 0.7,
      modelVersion: MODEL,
    });
    expect(verdicts[0].windowStart).toBeInstanceOf(Date);
    // Porte sur le verdict pour que la passerelle date la periode couverte
    // sans importer les constantes du fenetrage.
    expect(verdicts[0].windowSeconds).toBe(60);
    expect(upserts.every((u) => u.mode === 'ACTIVE')).toBe(true);
  });

  it('en active, remonte AUSSI les fenetres calmes', async () => {
    // Sans elles le front descendant n'arrive jamais : l'episode resterait
    // ouvert pour toujours et une seule panne serait signalee.
    const service = build('active', false);
    await service.onModuleInit();

    const verdicts = await run(service);
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts.every((v) => v.alert === false)).toBe(true);
  });

  it('sidecar injoignable : aucun verdict, mais la fenetre est conservee', async () => {
    // FAIL CLOSED. Une panne de reseau n'est pas une preuve de normalite ; la
    // rendre avec `alert: false` fermerait un episode ouvert.
    const service = build('active', true, true);
    await service.onModuleInit();

    expect(await run(service)).toEqual([]);
    expect(upserts.length).toBeGreaterThan(0);
    expect(upserts.every((u) => u.anomalyScore === null)).toBe(true);
  });

  it('desactive, reste un no-op qui ne leve pas', async () => {
    const service = build('active', true);
    (service as any).enabled = false;

    expect(await run(service)).toEqual([]);
    expect(upserts).toEqual([]);
  });
});

describe('MlScoringService — plafond d appels au sidecar', () => {
  it('au plafond, refuse SANS attendre ; la place liberee, accepte de nouveau', async () => {
    let release!: () => void;
    const pending = new Promise<void>((r) => (release = r));
    const score = jest.fn(async () => {
      await pending;
      return { anomaly_score: 0.1, threshold: 0.7, alert: false } as never;
    });
    const service = new MlScoringService(
      {} as unknown as PrismaService,
      {} as unknown as MlBaselineService,
      { score } as unknown as MlSidecarClient,
      new ConfigService({ ml: { enabled: true, mode: 'shadow', maxConcurrent: 1 } }),
    );
    const bounded = (service as unknown as {
      scoreBounded: (f: unknown) => Promise<unknown>;
    }).scoreBounded.bind(service);

    const first = bounded({});
    // Le second n'attend pas la place : il leve tout de suite, et
    // `handleWindow` prend alors son chemin FAIL CLOSED (score nul).
    await expect(bounded({})).rejects.toThrow('sidecar sature');
    expect(score).toHaveBeenCalledTimes(1);

    release();
    await first;
    await expect(bounded({})).resolves.toBeDefined();
    expect(score).toHaveBeenCalledTimes(2);
  });
});
