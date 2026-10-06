import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { passThroughCache } from '../cache/cache.testing';

import { MlMetricsController } from './ml-metrics.controller';
import { MlMetricsService } from './ml-metrics.service';

const superAdmin: any = { id: 'u0', role: 'SUPER_ADMIN', companyId: null };
const clientAdmin: any = { id: 'u1', role: 'CLIENT_ADMIN', companyId: 'company-a' };
const orphan: any = { id: 'u2', role: 'CLIENT_ADMIN', companyId: null };

/**
 * Toutes les valeurs liees d'une requete, fragments imbriques compris.
 *
 * Reconnaissance par FORME et non par `instanceof Prisma.Sql` : la classe n'est
 * pas exportee a l'execution par le client genere, seulement comme type.
 */
const isSqlFragment = (value: unknown): value is { values: unknown[] } =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as { values?: unknown }).values) &&
  Array.isArray((value as { strings?: unknown }).strings);

const flatten = (values: unknown[]): unknown[] =>
  values.flatMap((value) => (isSqlFragment(value) ? flatten(value.values) : [value]));

const makeService = (episodeRows: any[] = []) => {
  const bound: unknown[][] = [];
  const prismaWhere: any[] = [];

  const prisma: any = {
    $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      bound.push(flatten(values));
      // Seule la requete d'episodes lit ValidationRequest : on la reconnait a
      // son texte pour pouvoir lui rendre des lignes sans toucher aux autres.
      const sql = strings.join('');
      return Promise.resolve(sql.includes('ValidationRequest') ? episodeRows : []);
    },
    mlWindowScore: {
      groupBy: ({ where }: any) => {
        prismaWhere.push(where);
        return Promise.resolve([]);
      },
      count: ({ where }: any) => {
        prismaWhere.push(where);
        return Promise.resolve(0);
      },
      findFirst: ({ where }: any) => {
        prismaWhere.push(where);
        return Promise.resolve(null);
      },
    },
  };

  const sidecar: any = {
    meta: async () => null,
    status: async () => ({ status: 'unreachable', error: 'ECONNREFUSED' }),
    breaker: () => ({ open: false, openUntil: null, consecutiveFailures: 0 }),
  };
  const config: any = { get: () => true };

  return {
    service: new MlMetricsService(prisma, sidecar, config, passThroughCache),
    bound,
    prismaWhere,
  };
};

const window = { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-02-01T00:00:00Z') };

/**
 * ═══ CE QUE CE FICHIER PROTEGE ═══
 *
 * `$queryRaw` CONTOURNE entierement l'extension de cloisonnement tenant. Les
 * quatre requetes de ce service doivent donc porter `companyId` ELLES-MEMES.
 * C'est la spec que `tenant-prisma.ts` reclame pour tout chemin brut, et la
 * seule protection de celui-ci.
 */
describe('MlMetricsService — cloisonnement des requetes brutes', () => {
  it('injecte le companyId du role tenant dans CHAQUE requete brute', async () => {
    const { service, bound } = makeService();
    await service.accuracy(window, clientAdmin);

    expect(bound.length).toBeGreaterThan(0);
    for (const values of bound) {
      expect(values).toContain('company-a');
    }
  });

  it('ignore un companyId absent pour un SUPER_ADMIN : il voit tout', async () => {
    const { service, bound } = makeService();
    await service.accuracy(window, superAdmin);

    for (const values of bound) {
      expect(values.filter((v) => typeof v === 'string')).toHaveLength(0);
    }
  });

  it('applique le selecteur de societe du SUPER_ADMIN quand il en donne un', async () => {
    const { service, bound } = makeService();
    await service.accuracy({ ...window, companyId: 'company-b' }, superAdmin);

    for (const values of bound) {
      expect(values).toContain('company-b');
    }
  });

  // Un role tenant qui NOMME une autre societe est refuse, jamais corrige en
  // silence : une requete qui demande ce qu'elle n'a pas le droit d'avoir doit
  // echouer bruyamment.
  it('REFUSE un role tenant qui designe une societe etrangere', async () => {
    const { service } = makeService();
    await expect(
      service.accuracy({ ...window, companyId: 'company-b' }, clientAdmin),
    ).rejects.toThrow(ForbiddenException);
  });

  // Inatteignable via HTTP (JwtAuthGuard rejette ces comptes), mais on echoue
  // ferme plutot que de lancer une requete brute SANS filtre si ce chemin
  // devenait accessible.
  it('REFUSE un contexte tenant sans societe plutot que de ne rien filtrer', async () => {
    const { service } = makeService();
    await expect(service.accuracy(window, orphan)).rejects.toThrow(ForbiddenException);
  });

  it('borne aussi les lectures par le client Prisma', async () => {
    const { service, prismaWhere } = makeService();
    await service.accuracy({ ...window, companyId: 'company-b' }, superAdmin);

    expect(prismaWhere.length).toBeGreaterThan(0);
    for (const where of prismaWhere) {
      expect(where.companyId).toBe('company-b');
    }
  });
});

describe('MlMetricsService — honnetete de la reponse', () => {
  it('nomme ce qui n’est PAS calculable au lieu de le taire', async () => {
    const { service } = makeService();
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.episodes.notComputable).toEqual(['precision', 'accuracy', 'f1']);
    expect(result.episodes.caveat).toMatch(/detecteur a seuils/);
  });

  /**
   * La liste est CALCULEE, pas ecrite en dur. Le jour ou le mode actif fait
   * etiqueter des episodes ouverts par le modele, la precision existe — et un
   * ecran qui continuerait d'afficher « non calculable » mentirait a son tour.
   *
   * L'exactitude, elle, ne sort JAMAIS de la liste : elle demanderait une
   * etiquette sur chaque fenetre saine. C'est le chiffre a 93,8 % qu'on refuse.
   */
  it('sort la precision de la liste des que le modele a des episodes etiquetes', async () => {
    const { service } = makeService([
      { label: 'REAL_FAULT', status: 'ANSWERED', metric: 'ML_CURRENT', window_start: new Date(), first_alert: null },
      { label: 'FALSE_ALARM', status: 'ANSWERED', metric: 'ML_CURRENT', window_start: new Date(), first_alert: null },
    ]);
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.episodes.notComputable).not.toContain('precision');
    expect(result.episodes.notComputable).toContain('accuracy');
    expect(result.episodes.model.precision).toBe(0.5);
  });

  /**
   * Un episode ouvert par le MODELE porte `metric = 'ML_CURRENT'`, alors que
   * le flux de scores est toujours ecrit en `CURRENT`. Les deux populations ne
   * doivent pas etre melangees : l'une donne un rappel, l'autre une precision.
   */
  it('separe les episodes de la regle de ceux du modele', async () => {
    const now = new Date();
    const { service } = makeService([
      { label: 'REAL_FAULT', status: 'ANSWERED', metric: 'CURRENT', window_start: now, first_alert: new Date(now.getTime() - 600_000) },
      { label: 'REAL_FAULT', status: 'ANSWERED', metric: 'CURRENT', window_start: now, first_alert: null },
      { label: 'REAL_FAULT', status: 'ANSWERED', metric: 'ML_CURRENT', window_start: now, first_alert: null },
    ]);
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.episodes.rule.realFaults).toBe(2);
    expect(result.episodes.rule.detectedByModel).toBe(1);
    expect(result.episodes.rule.recall).toBe(0.5);
    // Avance SIGNEE : le modele a parle 10 min avant l'ouverture de l'episode.
    expect(result.episodes.rule.medianLeadTimeMin).toBe(10);
    expect(result.episodes.model.labelled).toBe(1);
  });

  // Un episode ouvert sans reponse n'est pas « aucun episode » : l'ecran doit
  // pouvoir dire qu'on attend les techniciens.
  it('compte les episodes en attente separement des etiquetes', async () => {
    const { service } = makeService([
      { label: null, status: 'PENDING', metric: 'CURRENT', window_start: new Date(), first_alert: null },
    ]);
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.episodes.labelledEpisodes).toBe(0);
    expect(result.episodes.pendingEpisodes).toBe(1);
  });

  // Sans etiquette, un rappel de 0 se lirait comme « le modele ne detecte
  // rien ». C'est `null` : inconnu, pas nul.
  it('rend null et non zero quand aucun episode n’est etiquete', async () => {
    const { service } = makeService();
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.episodes.labelledEpisodes).toBe(0);
    expect(result.episodes.rule.recall).toBeNull();
    expect(result.episodes.rule.medianLeadTimeMin).toBeNull();
    expect(result.episodes.model.precision).toBeNull();
    expect(result.coverage.scoredRate).toBeNull();
  });

  // Le sidecar injoignable ne doit pas faire tomber la page : le seuil et le
  // budget deviennent inconnus, le reste tient.
  it('survit a un sidecar injoignable', async () => {
    const { service } = makeService();
    const result: any = await service.accuracy(window, superAdmin);

    expect(result.sidecarReachable).toBe(false);
    expect(result.model).toBeNull();
  });
});

describe('MlMetricsService.status', () => {
  it('rend un sidecar injoignable sans lever, et un flux vide', async () => {
    const { service } = makeService();
    const result = await service.status(superAdmin);

    expect(result.sidecar.status).toBe('unreachable');
    expect(result.breaker.open).toBe(false);
    expect(result.lastScoredWindowAt).toBeNull();
    expect(result.unscoredWindows).toEqual({ count: 0, sinceMinutes: 15 });
  });

  // Une fenetre d'amorcage n'a pas de score PAR CONSTRUCTION : la compter
  // afficherait une panne sur toute machine qui n'a pas encore de baseline.
  it('exclut les fenetres BOOTSTRAP du compte des fenetres sans score', async () => {
    const { service, prismaWhere } = makeService();
    await service.status(superAdmin, 'company-b');

    const unscored = prismaWhere.find((w) => w.anomalyScore === null);
    expect(unscored.mode).toEqual({ not: 'BOOTSTRAP' });
    expect(unscored.companyId).toBe('company-b');
  });
});

describe('MlMetricsController — bornes de la fenetre', () => {
  const captured: any[] = [];
  const service: any = {
    accuracy: async (q: any) => {
      captured.push(q);
      return {};
    },
  };
  const controller = new MlMetricsController(service);

  beforeEach(() => {
    captured.length = 0;
  });

  it('par defaut, les 30 derniers jours', async () => {
    await controller.accuracy(superAdmin);
    const { from, to } = captured[0];
    expect(Math.round((to.getTime() - from.getTime()) / 86_400_000)).toBe(30);
  });

  // Levee SYNCHRONE, avant tout acces a la base.
  it('REFUSE une date illisible plutot que de la remplacer', () => {
    expect(() => controller.accuracy(superAdmin, 'hier')).toThrow(BadRequestException);
    expect(captured).toHaveLength(0);
  });

  it('REFUSE une fenetre inversee ou vide', () => {
    expect(() =>
      controller.accuracy(superAdmin, '2026-02-01T00:00:00Z', '2026-01-01T00:00:00Z'),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.accuracy(superAdmin, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
    ).toThrow(BadRequestException);
    expect(captured).toHaveLength(0);
  });
});
