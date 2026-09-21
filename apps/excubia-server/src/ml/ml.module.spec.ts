import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';

import { PrismaService } from '../prisma/prisma.service';
import { MlBaselineService } from './ml-baseline.service';
import { MlModule } from './ml.module';
import { MlScoringService } from './ml-scoring.service';
import { MlSidecarClient } from './ml-sidecar.client';

/**
 * Le graphe d'injection resout-il vraiment ?
 *
 * Aucun autre test du depot ne le prouve : les specs generees par le CLI Nest
 * font `providers: [XService]` sans mock et echouent toutes sur
 * « Nest can't resolve dependencies ». Celle-ci fournit un Prisma factice et
 * compile le module pour de bon.
 */
const FAKE_PRISMA: Record<string, unknown> = {
  mlBaseline: { findUnique: async () => null, upsert: async () => ({}) },
  mlWindowScore: { findFirst: async () => null, findMany: async () => [], upsert: async () => ({}) },
};
FAKE_PRISMA.$extends = () => FAKE_PRISMA;
FAKE_PRISMA.$on = () => undefined;
FAKE_PRISMA.$connect = async () => undefined;
FAKE_PRISMA.$disconnect = async () => undefined;

describe('MlModule', () => {
  const build = (env: Record<string, string> = {}) =>
    Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              ml: {
                enabled: env.ML_SCORING_ENABLED === 'true',
                mode: env.ML_SCORING_MODE === 'active' ? 'active' : 'shadow',
                sidecarUrl: 'http://sidecar:8000',
                timeoutMs: 2000,
              },
            }),
          ],
        }),
        MlModule,
      ],
    })
      .overrideProvider(PrismaService)
      // `$extends` parce que `PrismaModule` enveloppe le client dans
      // l'extension de cloisonnement tenant (`createTenantPrisma`). Le faux se
      // rend lui-meme : ce test verifie le CABLAGE, pas les requetes.
      .useValue(FAKE_PRISMA)
      .compile();

  it('resout ses trois fournisseurs', async () => {
    const moduleRef = await build();
    expect(moduleRef.get(MlScoringService)).toBeDefined();
    expect(moduleRef.get(MlBaselineService)).toBeDefined();
    expect(moduleRef.get(MlSidecarClient)).toBeDefined();
  });

  it('desactive, il n’appelle jamais le sidecar au demarrage', async () => {
    const calls: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (url: string) => {
      calls.push(url);
      throw new Error('ne devrait pas etre appele');
    }) as unknown as typeof fetch;

    const moduleRef = await build({ ML_SCORING_ENABLED: 'false' });
    await moduleRef.init();
    global.fetch = realFetch;

    // Le defaut est OFF, et OFF veut dire silencieux : ni requete, ni tampon.
    expect(calls).toEqual([]);
  });

  it('desactive, observeCurrent est un no-op qui ne leve pas', async () => {
    const moduleRef = await build({ ML_SCORING_ENABLED: 'false' });
    const scoring = moduleRef.get(MlScoringService);
    await expect(
      scoring.observeCurrent(
        { id: 'm1', companyId: 'c1' },
        { timestamp: 1_786_000_000, rms: 3.2 },
      ),
      // Tableau VIDE et non `undefined` : eteint, le service ne remonte aucun
      // verdict, donc la passerelle n'a rien sur quoi agir.
    ).resolves.toEqual([]);
    expect(scoring.counters.machines).toBe(0);
  });
});
