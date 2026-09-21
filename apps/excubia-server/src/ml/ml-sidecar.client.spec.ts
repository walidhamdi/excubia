import { ConfigService } from '@nestjs/config';

import { MlSidecarClient } from './ml-sidecar.client';
import { FeatureVector } from './window-features';

/**
 * Le client, et surtout ses REFUS.
 *
 * Le chemin heureux est trivial ; ce qui compte est le comportement quand le
 * sidecar ne repond pas, parce que c'est ce qui decide si une panne du service
 * ML devient une panne d'ingestion MQTT.
 */

const FEATURES: FeatureVector = {
  mean: 3.28,
  std: 0.61,
  min: 2.4,
  max: 4.1,
  range: 1.7,
  slope: 0,
  deviation: 0.04,
  delta_lag1: 0.05,
};

const config = (over: Record<string, unknown> = {}) =>
  ({
    get: (key: string) =>
      ({
        'ml.sidecarUrl': 'http://sidecar:8000',
        'ml.timeoutMs': 50,
        ...over,
      })[key],
  }) as unknown as ConfigService;

describe('MlSidecarClient', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('envoie les huit features et rend la reponse du sidecar', async () => {
    let sentBody: string | undefined;
    global.fetch = (async (_url: string, init: RequestInit) => {
      sentBody = init.body as string;
      return {
        ok: true,
        json: async () => ({
          anomaly_score: 0.42,
          threshold: 0.7017,
          alert: false,
          model: 'IsolationForest',
          model_version: 'v2-current-20260825',
          sensor: 'CURRENT',
          feature_columns: [],
        }),
      };
    }) as unknown as typeof fetch;

    const result = await new MlSidecarClient(config()).score(FEATURES);
    expect(result.alert).toBe(false);
    expect(Object.keys(JSON.parse(sentBody!))).toEqual([
      'mean',
      'std',
      'min',
      'max',
      'range',
      'slope',
      'deviation',
      'delta_lag1',
    ]);
  });

  it('LEVE sur un statut non-OK — jamais un score par defaut', async () => {
    global.fetch = (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(new MlSidecarClient(config()).score(FEATURES)).rejects.toThrow(
      'HTTP 503',
    );
  });

  it('LEVE sur expiration — la fenetre est abandonnee, pas mise en file', async () => {
    global.fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new Error('AbortError')),
        );
      })) as unknown as typeof fetch;

    await expect(new MlSidecarClient(config()).score(FEATURES)).rejects.toThrow();
  });

  it('ouvre le disjoncteur apres 5 echecs et cesse d’appeler', async () => {
    let calls = 0;
    global.fetch = (async () => {
      calls += 1;
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const client = new MlSidecarClient(config());
    for (let i = 0; i < 12; i += 1) {
      await expect(client.score(FEATURES)).rejects.toThrow();
    }

    // Sans disjoncteur, un sidecar arrete produirait une requete par fenetre
    // et par machine, indefiniment — plus une ligne de journal a chaque fois.
    expect(calls).toBe(5);
  });

  it('referme le disjoncteur quand le service revient', async () => {
    let mode: 'ko' | 'ok' = 'ko';
    global.fetch = (async () => {
      if (mode === 'ko') throw new Error('ECONNREFUSED');
      return {
        ok: true,
        json: async () => ({
          anomaly_score: 0.4,
          threshold: 0.7,
          alert: false,
          model: 'IsolationForest',
          model_version: 'v2',
          sensor: 'CURRENT',
          feature_columns: [],
        }),
      };
    }) as unknown as typeof fetch;

    const client = new MlSidecarClient(config());
    for (let i = 0; i < 4; i += 1) {
      await expect(client.score(FEATURES)).rejects.toThrow();
    }
    mode = 'ok';
    await expect(client.score(FEATURES)).resolves.toBeDefined();

    // Le compteur est remis a zero : 4 nouveaux echecs ne doivent pas ouvrir
    // le disjoncteur au premier.
    mode = 'ko';
    let calls = 0;
    global.fetch = (async () => {
      calls += 1;
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    for (let i = 0; i < 4; i += 1) {
      await expect(client.score(FEATURES)).rejects.toThrow();
    }
    expect(calls).toBe(4);
  });

  it('healthy() rend false sur 503 plutot que de lever', async () => {
    global.fetch = (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(new MlSidecarClient(config()).healthy()).resolves.toBe(false);
  });

  it('healthy() rend false quand rien ne repond', async () => {
    global.fetch = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    await expect(new MlSidecarClient(config()).healthy()).resolves.toBe(false);
  });
});
