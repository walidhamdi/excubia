import { ForbiddenException } from '@nestjs/common';
import { applyTenantScope } from './tenant-prisma';
import type { TenantContext } from '../common/tenant-context';

const clientAdmin: TenantContext = {
  userId: 'u1',
  role: 'CLIENT_ADMIN',
  companyId: 'company-a',
};
const superAdmin: TenantContext = {
  userId: 'u0',
  role: 'SUPER_ADMIN',
  companyId: null,
};
const technician: TenantContext = {
  userId: 'u2',
  role: 'TECHNICIAN',
  companyId: 'company-a',
};

describe('applyTenantScope', () => {
  describe('injection du filtre societe', () => {
    it('ANDs the tenant filter onto a findMany where', () => {
      const { args } = applyTenantScope(
        'Machine',
        'findMany',
        { where: { status: 'ERROR' } },
        clientAdmin,
      );
      expect(args).toEqual({
        where: { AND: [{ status: 'ERROR' }, { companyId: 'company-a' }] },
      });
    });

    it('adds a where to a findMany that had none', () => {
      const { args } = applyTenantScope('Machine', 'findMany', {}, clientAdmin);
      expect(args).toEqual({ where: { companyId: 'company-a' } });
    });

    it('merges at the top level for findUnique, keeping the unique field reachable', () => {
      // Prisma requires a unique field at the top level of a unique-where;
      // burying it under AND makes the call invalid.
      const { args } = applyTenantScope(
        'Machine',
        'findUnique',
        { where: { id: 'm1' } },
        clientAdmin,
      );
      expect(args).toEqual({ where: { id: 'm1', companyId: 'company-a' } });
    });

    it('scopes relation-scoped models through their machine', () => {
      const { args } = applyTenantScope(
        'RepairOrder',
        'findMany',
        {},
        clientAdmin,
      );
      expect(args).toEqual({ where: { machine: { companyId: 'company-a' } } });
    });

    it('scopes Company on its own id', () => {
      const { args } = applyTenantScope('Company', 'findMany', {}, clientAdmin);
      expect(args).toEqual({ where: { id: 'company-a' } });
    });

    it('narrows update / delete so a foreign id matches nothing', () => {
      for (const operation of ['update', 'delete']) {
        const { args } = applyTenantScope(
          'Machine',
          operation,
          { where: { id: 'machine-of-b' } },
          clientAdmin,
        );
        expect(args).toEqual(
          expect.objectContaining({
            where: { id: 'machine-of-b', companyId: 'company-a' },
          }),
        );
      }
    });

    it('narrows deleteMany, so a bare deleteMany cannot wipe other tenants', () => {
      const { args } = applyTenantScope(
        'Machine',
        'deleteMany',
        {},
        clientAdmin,
      );
      expect(args).toEqual({ where: { companyId: 'company-a' } });
    });
  });

  describe('tentatives de contournement', () => {
    it('cannot be widened by a caller-supplied companyId on a filter where', () => {
      const { args } = applyTenantScope(
        'Machine',
        'findMany',
        { where: { companyId: 'company-b' } },
        clientAdmin,
      );
      // Both clauses are ANDed, so the query matches nothing rather than B's rows.
      expect(args).toEqual({
        where: {
          AND: [{ companyId: 'company-b' }, { companyId: 'company-a' }],
        },
      });
    });

    it('overrides a caller-supplied companyId on a unique where', () => {
      const { args } = applyTenantScope(
        'Machine',
        'findUnique',
        { where: { id: 'm1', companyId: 'company-b' } },
        clientAdmin,
      );
      expect(args).toEqual({ where: { id: 'm1', companyId: 'company-a' } });
    });

    it('overwrites a companyId planted in a create payload', () => {
      const { args } = applyTenantScope(
        'Zone',
        'create',
        { data: { name: 'Atelier', companyId: 'company-b' } },
        clientAdmin,
      );
      expect(args).toEqual({
        data: { name: 'Atelier', companyId: 'company-a' },
      });
    });
  });

  describe('creates', () => {
    it('stamps companyId on a create', () => {
      const { args } = applyTenantScope(
        'Zone',
        'create',
        { data: { name: 'Atelier' } },
        clientAdmin,
      );
      expect(args).toEqual({
        data: { name: 'Atelier', companyId: 'company-a' },
      });
    });

    it('stamps companyId on every row of a createMany', () => {
      const { args } = applyTenantScope(
        'Zone',
        'createMany',
        { data: [{ name: 'A' }, { name: 'B' }] },
        clientAdmin,
      );
      expect(args).toEqual({
        data: [
          { name: 'A', companyId: 'company-a' },
          { name: 'B', companyId: 'company-a' },
        ],
      });
    });

    it('stamps the create branch of an upsert and narrows its where', () => {
      const { args } = applyTenantScope(
        'Zone',
        'upsert',
        { where: { id: 'z1' }, create: { name: 'A' }, update: { name: 'A' } },
        clientAdmin,
      );
      expect(args).toEqual({
        where: { id: 'z1', companyId: 'company-a' },
        create: { name: 'A', companyId: 'company-a' },
        update: { name: 'A' },
      });
    });

    it('refuses a Company create for anyone but SUPER_ADMIN', () => {
      expect(() =>
        applyTenantScope(
          'Company',
          'create',
          { data: { name: 'X' } },
          clientAdmin,
        ),
      ).toThrow(ForbiddenException);
    });

    it('flags the machine of a relation-scoped create for an ownership check', () => {
      const { parentsToVerify } = applyTenantScope(
        'Event',
        'create',
        { data: { machineId: 'm1', sensorType: 'CURRENT' } },
        clientAdmin,
      );
      expect(parentsToVerify).toEqual([{ delegate: 'machine', id: 'm1' }]);
    });

    it('reads the machine out of a nested connect too', () => {
      const { parentsToVerify } = applyTenantScope(
        'Event',
        'create',
        { data: { machine: { connect: { id: 'm2' } } } },
        clientAdmin,
      );
      expect(parentsToVerify).toEqual([{ delegate: 'machine', id: 'm2' }]);
    });

    it('refuses a relation-scoped create with no machine', () => {
      expect(() =>
        applyTenantScope('Event', 'create', { data: {} }, clientAdmin),
      ).toThrow(ForbiddenException);
    });
  });

  describe('echappements', () => {
    it('lets SUPER_ADMIN through untouched', () => {
      const original = { where: { status: 'ERROR' } };
      const { args } = applyTenantScope(
        'Machine',
        'findMany',
        original,
        superAdmin,
      );
      expect(args).toBe(original);
    });

    it('lets calls with no context through — MQTT gateway, crons, seed', () => {
      const original = { where: { id: 'm1' } };
      const { args } = applyTenantScope(
        'Machine',
        'findUnique',
        original,
        undefined,
      );
      expect(args).toBe(original);
    });

    it('scope desormais la famille escalade, la KB et les reglages', () => {
      // INVERSION DU TEST DU LOT 2. Il documentait alors la fuite : ces
      // modeles n'etaient PAS filtres, donc une regle d'escalade d'une usine
      // s'appliquait aux autres. Il verifie maintenant le contraire.
      for (const model of ['EscalationRule', 'DowntimeThreshold']) {
        const { args } = applyTenantScope(model, 'findMany', {}, clientAdmin);
        expect(args).toEqual({ where: { companyId: 'company-a' } });
      }

      // Escalade en cascade : niveaux et destinataires heritent de leur regle.
      expect(applyTenantScope('EscalationLevel', 'findMany', {}, clientAdmin).args).toEqual({
        where: { rule: { companyId: 'company-a' } },
      });
      expect(applyTenantScope('EscalationLevelUser', 'findMany', {}, clientAdmin).args).toEqual({
        where: { level: { rule: { companyId: 'company-a' } } },
      });

      // Notifications, alertes et renforts remontent a la machine du ticket.
      for (const model of ['EscalationNotification', 'DowntimeAlert', 'ReinforcementRequest']) {
        const { args } = applyTenantScope(model, 'findMany', {}, clientAdmin);
        expect(args).toEqual({ where: { ticket: { machine: { companyId: 'company-a' } } } });
      }
    });

    it('reglages : les siens ET les valeurs plateforme partagees', () => {
      // `companyId` null = valeur par defaut plateforme, qu'une societe
      // surcharge. Un reglage absent doit retomber sur celui de la plateforme,
      // sinon chaque societe devrait tout redefinir avant de fonctionner.
      const { args } = applyTenantScope('Setting', 'findMany', {}, clientAdmin);
      expect(args).toEqual({
        where: { OR: [{ companyId: 'company-a' }, { companyId: null }] },
      });
    });

    it('base de connaissances : SES fiches seulement', () => {
      // DECISION CHANGEE. Elle etait `ownOrShared`, au motif qu'un code erreur
      // KOMAX est le meme partout. En pratique toutes les fiches naissaient
      // sans societe (creation automatique a la resolution d'un ordre) : elles
      // etaient donc TOUTES partagees, et la fiche KOMAX d'une usine
      // s'affichait chez un client qui n'a aucun KOMAX.
      //
      // La colonne reste nullable — de futures fiches plateforme explicitement
      // partagees restent possibles — mais plus rien ne partage par defaut.
      const { args } = applyTenantScope('KnowledgeBase', 'findMany', {}, clientAdmin);
      expect(args).toEqual({ where: { companyId: 'company-a' } });
    });

    it('scope le heartbeat par son BOITIER, plus par la machine', () => {
      // Regression du lot flotte : JetsonHeartbeat a perdu sa relation
      // `machine`, mais le filtre la cherchait encore — ce qui rendait
      // GET /machines/heartbeats cross-societes.
      expect(applyTenantScope('JetsonHeartbeat', 'findMany', {}, clientAdmin).args).toEqual({
        where: { jetson: { companyId: 'company-a' } },
      });
    });

    it('scope les boitiers eux-memes', () => {
      expect(applyTenantScope('Jetson', 'findMany', {}, clientAdmin).args).toEqual({
        where: { companyId: 'company-a' },
      });
    });

    it('scopes a TECHNICIAN exactly like any other tenant-bound role', () => {
      const { args } = applyTenantScope('Machine', 'findMany', {}, technician);
      expect(args).toEqual({ where: { companyId: 'company-a' } });
    });
  });

  describe('garde-fou', () => {
    it('refuses a tenant-bound context with no company instead of running unfiltered', () => {
      const broken: TenantContext = {
        userId: 'u9',
        role: 'CLIENT_ADMIN',
        companyId: null,
      };
      expect(() => applyTenantScope('Machine', 'findMany', {}, broken)).toThrow(
        ForbiddenException,
      );
    });
  });

  /**
   * `MlWindowScore` etait ABSENT de la table des modeles scopes : le flux de
   * scores ML etait donc lisible en entier par n'importe quel role, alors que
   * le schema denormalise `companyId` sur la ligne precisement pour que le
   * filtrage tenant s'y applique. Ces deux cas verrouillent l'entree.
   */
  describe('MlWindowScore', () => {
    it('borne la lecture du flux de scores a la societe du role tenant', () => {
      const { args } = applyTenantScope(
        'MlWindowScore',
        'groupBy',
        { by: ['mode'], where: { mode: 'SHADOW' } },
        clientAdmin,
      );
      expect(args).toEqual({
        by: ['mode'],
        where: { AND: [{ mode: 'SHADOW' }, { companyId: 'company-a' }] },
      });
    });

    it('laisse passer le SUPER_ADMIN, qui est cross-societes par definition', () => {
      const { args } = applyTenantScope(
        'MlWindowScore',
        'count',
        { where: { anomalyScore: { not: null } } },
        superAdmin,
      );
      expect(args).toEqual({ where: { anomalyScore: { not: null } } });
    });
  });

});
