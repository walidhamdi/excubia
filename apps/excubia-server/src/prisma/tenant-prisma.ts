import { ForbiddenException, Logger } from '@nestjs/common';
import { getTenantContext, type TenantContext } from '../common/tenant-context';
import { PrismaService } from './prisma.service';

/** DI token for the tenant-scoped client. */
export const TENANT_PRISMA = 'TENANT_PRISMA';

const logger = new Logger('TenantPrisma');

/**
 * Comment un modele est rattache a une societe.
 *
 * `where` construit le filtre de lecture ; `stampCompany` dit si une creation
 * doit porter la colonne `companyId` ; `parent` designe la reference dont
 * l'appartenance doit etre verifiee avant d'ecrire — une ligne fille ne doit
 * pas pouvoir se greffer sur un parent d'une autre societe.
 */
export interface ScopeRule {
  readonly where: (companyId: string) => Record<string, unknown>;
  readonly stampCompany?: boolean;
  readonly parent?: {
    /** Champ portant l'identifiant du parent dans les donnees de creation. */
    readonly field: string;
    /** Delegue Prisma a interroger pour verifier l'appartenance. */
    readonly delegate: ParentDelegate;
  };
  /** Refuse toute creation par un compte scope. */
  readonly forbidCreate?: boolean;
}

export type ParentDelegate = 'machine' | 'escalationRule' | 'escalationLevel';

const byCompany = (companyId: string) => ({ companyId });
const viaMachine = (companyId: string) => ({ machine: { companyId } });
const viaTicket = (companyId: string) => ({ ticket: { machine: { companyId } } });
/** La ligne appartient a la societe, OU est une valeur plateforme partagee. */
const ownOrShared = (companyId: string) => ({ OR: [{ companyId }, { companyId: null }] });

/**
 * Les modeles scopes. Tout ce qui n'y figure pas n'est PAS filtre.
 *
 * Depuis ce lot, toute table porteuse d'information client y figure — la
 * famille escalade, les seuils, la base de connaissances et les reglages
 * etaient jusqu'ici partages entre toutes les usines.
 */
const SCOPED_MODELS: Record<string, ScopeRule> = {
  Company: { where: (companyId) => ({ id: companyId }), forbidCreate: true },
  Zone: { where: byCompany, stampCompany: true },
  Machine: { where: byCompany, stampCompany: true },
  User: { where: byCompany, stampCompany: true },
  Jetson: { where: byCompany, stampCompany: true },

  Event: { where: viaMachine, parent: { field: 'machineId', delegate: 'machine' } },
  RepairOrder: { where: viaMachine, parent: { field: 'machineId', delegate: 'machine' } },
  PlannedStop: { where: viaMachine, parent: { field: 'machineId', delegate: 'machine' } },
  MachineTechnician: { where: viaMachine, parent: { field: 'machineId', delegate: 'machine' } },

  // Le heartbeat suit le BOITIER depuis le lot flotte et n'a plus de relation
  // `machine` : le filtre la cherchait encore, ce qui rendait
  // `GET /machines/heartbeats` cross-societes.
  JetsonHeartbeat: { where: (companyId) => ({ jetson: { companyId } }) },

  // Famille escalade — la fuite documentee au lot 2, fermee ici.
  EscalationRule: { where: byCompany, stampCompany: true },
  EscalationLevel: {
    where: (companyId) => ({ rule: { companyId } }),
    parent: { field: 'ruleId', delegate: 'escalationRule' },
  },
  EscalationLevelUser: {
    where: (companyId) => ({ level: { rule: { companyId } } }),
    parent: { field: 'levelId', delegate: 'escalationLevel' },
  },
  EscalationNotification: { where: viaTicket },
  DowntimeAlert: { where: viaTicket },
  ReinforcementRequest: { where: viaTicket },
  DowntimeThreshold: { where: byCompany, stampCompany: true },

  // Societe OU plateforme : on lit les siennes et les partagees, on n'ecrit
  // que les siennes.
  // Une fiche appartient a UNE societe. Elle etait `ownOrShared` : toute fiche
  // sans societe (le cas de toutes les fiches auto-creees) etait donc visible
  // par TOUT LE MONDE — la fiche KOMAX d'une usine s'affichait chez un client
  // qui n'a aucun KOMAX. La colonne reste nullable (porte ouverte a de futures
  // fiches plateforme, decision non prise), mais plus rien ne les partage.
  // Une demande porte son `companyId` (denormalise depuis la machine) : le
  // filtre est direct. Le ciblage par technicien, lui, n'est PAS ici — c'est
  // une regle metier, pas une frontiere de tenant, et le service l'applique
  // explicitement.
  ValidationRequest: { where: byCompany, stampCompany: true },
  // Meme raison que ci-dessus : `companyId` est denormalise sur la periode
  // parce que le filtrage tenant s'applique a chaque lecture de ce flux.
  //
  // ⚠️ CE SCOPING NE PROTEGE QUE LE CLIENT PRISMA. L'agregation de
  // `DowntimeService` passe par `$queryRaw`, qui contourne entierement cette
  // extension — elle injecte donc `companyId` explicitement.
  //
  // Ce commentaire a longtemps affirme qu'« une spec le verifie » alors
  // qu'aucune n'existait, et le service injectait `PrismaService` brut : les
  // totaux etaient inter-societes pour tout role tenant. La spec existe
  // desormais — `downtime.service.spec.ts`, « cloisonnement du SQL brut ».
  MachineStateSpan: { where: byCompany, stampCompany: true },

  // ABSENT JUSQU'ICI, ET LE MODELE N'ETAIT DONC FILTRE POUR PERSONNE : le
  // commentaire de `applyTenantScope` est sans appel — « tout ce qui n'y figure
  // pas n'est PAS filtre ». Le schema, lui, denormalise `companyId` sur la
  // ligne « parce que le filtrage tenant s'applique a chaque lecture de ce
  // flux » : l'intention existait, l'entree manquait.
  //
  // Pas de `stampCompany` : le SEUL ecrivain est `MlScoringService.persist()`,
  // qui passe par `PrismaService` (non scope, chemin MQTT hors requete) et pose
  // `companyId` lui-meme. `MlBaselineService` fait de meme. Cette entree ne
  // borne donc que les LECTURES, et ne peut pas casser l'ingestion.
  MlWindowScore: { where: byCompany },
  ValidationTarget: { where: (companyId) => ({ request: { companyId } }) },

  KnowledgeBase: { where: byCompany, stampCompany: true },
  Setting: { where: ownOrShared, stampCompany: true },
};

/**
 * Operations taking a *filter* `where`: the tenant clause is ANDed onto it.
 */
const FILTER_WHERE_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'deleteMany',
]);

/**
 * Operations taking a *unique* `where`. Prisma requires a unique field at the
 * TOP LEVEL of that object, so the tenant clause has to be merged in beside it
 * — wrapping it in AND buries the unique field and Prisma rejects the call
 * ("needs at least one of `id` or `matricule` arguments"). Extra non-unique
 * filters alongside a unique one are supported (extendedWhereUnique, GA since
 * Prisma 5), and a row belonging to another company simply does not match:
 * reads return null, writes raise P2025.
 */
const UNIQUE_WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'update',
  'delete',
  'upsert',
]);

/**
 * ANDs the tenant filter onto whatever the caller passed, so a caller-supplied
 * `companyId` cannot widen the scope.
 */
const narrowFilterWhere = (
  where: unknown,
  filter: Record<string, unknown>,
): Record<string, unknown> => (where ? { AND: [where, filter] } : filter);

/**
 * Merges the tenant filter beside the caller's unique field. Ours is spread
 * last, so a caller-supplied `companyId` is overwritten rather than honoured.
 */
const narrowUniqueWhere = (
  where: unknown,
  filter: Record<string, unknown>,
): Record<string, unknown> => ({
  ...(where as Record<string, unknown> | undefined),
  ...filter,
});

/**
 * Lit l'identifiant du parent dans des donnees de creation, que l'appelant ait
 * utilise la forme scalaire (`machineId`) ou la forme relationnelle
 * (`machine: { connect: { id } }`).
 */
const readParentId = (
  data: Record<string, any> | undefined,
  field: string,
): string | undefined => {
  if (!data) return undefined;
  const scalar = data[field];
  if (typeof scalar === 'string') return scalar;
  const relation = field.replace(/Id$/, '');
  return data[relation]?.connect?.id;
};

export interface ParentCheck {
  readonly delegate: ParentDelegate;
  readonly id: string;
}

export interface ScopeDecision {
  /** Les arguments a passer a Prisma, clause tenant appliquee. */
  args: unknown;
  /**
   * Parents dont l'appartenance doit etre confirmee avant d'executer la
   * requete. Non vide uniquement pour les creations sur des modeles scopes par
   * relation, qui n'ont pas de `companyId` propre a marquer.
   */
  parentsToVerify: ParentCheck[];
}

/**
 * Applies the tenant clause to one Prisma call. Pure and synchronous, so the
 * isolation rules can be unit-tested exhaustively without a database — the
 * extension below is only the plumbing that runs it.
 *
 * Three escapes, all intentional:
 *   1. no context      — MQTT / cron / seed run outside any request and must
 *                        see every company. Those paths inject the raw
 *                        PrismaService; user-facing routes always have a
 *                        context because JwtAuthGuard runs first.
 *   2. SUPER_ADMIN     — the platform owner, by definition cross-company.
 *   3. unscoped models — the list above.
 */
export const applyTenantScope = (
  model: string | undefined,
  operation: string,
  args: unknown,
  context: TenantContext | undefined,
): ScopeDecision => {
  const passthrough: ScopeDecision = { args, parentsToVerify: [] };

  const rule = model ? SCOPED_MODELS[model] : undefined;
  if (!rule) return passthrough;
  if (!context) return passthrough;
  if (context.role === 'SUPER_ADMIN') return passthrough;

  const companyId = context.companyId;
  if (!companyId) {
    // JwtAuthGuard rejette les comptes tenant sans societe : inatteignable via
    // HTTP. On echoue fermement plutot que d'executer une requete non filtree
    // si ce chemin devenait accessible.
    logger.error(
      `Contexte tenant sans companyId (user ${context.userId}) — requete refusee`,
    );
    throw new ForbiddenException('Contexte tenant invalide');
  }

  const filter = rule.where(companyId);
  const next: Record<string, any> = { ...(args as Record<string, any>) };

  if (FILTER_WHERE_OPERATIONS.has(operation)) {
    next.where = narrowFilterWhere(next.where, filter);
  } else if (UNIQUE_WHERE_OPERATIONS.has(operation)) {
    next.where = narrowUniqueWhere(next.where, filter);
  }

  const parentsToVerify: ParentCheck[] = [];

  if (operation === 'create' || operation === 'createMany' || operation === 'upsert') {
    if (rule.forbidCreate) {
      throw new ForbiddenException('Seul un SUPER_ADMIN peut creer une societe');
    }

    const target = operation === 'upsert' ? 'create' : 'data';
    const payload = next[target];
    const rows: Record<string, any>[] = Array.isArray(payload) ? payload : [payload];

    if (rule.stampCompany) {
      next[target] = Array.isArray(payload)
        ? payload.map((row: Record<string, unknown>) => ({ ...row, companyId }))
        : payload
          ? { ...payload, companyId }
          : payload;
    }

    if (rule.parent) {
      // Rien a marquer : la ligne herite de son parent. C'est donc le parent
      // qu'il faut verifier.
      for (const row of rows) {
        const parentId = readParentId(row, rule.parent.field);
        if (!parentId) {
          throw new ForbiddenException(
            `${model} doit referencer un ${rule.parent.delegate}`,
          );
        }
        parentsToVerify.push({ delegate: rule.parent.delegate, id: parentId });
      }
    }
  }

  return { args: next, parentsToVerify };
};

/**
 * Compte les parents correspondants appartenant a la societe. Chaque delegue a
 * son propre chemin vers la societe : direct pour une machine ou une regle,
 * par le parent pour un niveau d'escalade.
 */
const countOwnedParent = (
  base: PrismaService,
  parent: ParentCheck,
  companyId: string,
): Promise<number> => {
  switch (parent.delegate) {
    case 'machine':
      return base.machine.count({ where: { id: parent.id, companyId } });
    case 'escalationRule':
      return base.escalationRule.count({ where: { id: parent.id, companyId } });
    case 'escalationLevel':
      return base.escalationLevel.count({
        where: { id: parent.id, rule: { companyId } },
      });
  }
};

/**
 * Builds the tenant-scoped Prisma client.
 *
 * Why a client extension and not a guard: a guard only sees the HTTP entry
 * point. Isolation enforced there has to be re-stated in every service a
 * handler happens to call, and the one place it gets forgotten is the leak.
 * At the query layer, a service physically cannot read another company's rows,
 * whoever calls it.
 */
export const createTenantPrisma = (base: PrismaService) =>
  base.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const decision = applyTenantScope(
            model,
            operation,
            args,
            getTenantContext(),
          );

          for (const parent of decision.parentsToVerify) {
            const companyId = getTenantContext()?.companyId as string;
            const owned = await countOwnedParent(base, parent, companyId);
            if (owned === 0) {
              throw new ForbiddenException(
                `${parent.delegate} ${parent.id} hors de votre societe`,
              );
            }
          }

          return query(decision.args as typeof args);
        },
      },
    },
  });

export type TenantPrisma = ReturnType<typeof createTenantPrisma>;
