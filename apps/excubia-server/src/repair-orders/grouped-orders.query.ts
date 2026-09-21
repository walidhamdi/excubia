import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';

/**
 * Vue GROUPEE PAR MACHINE des ordres de reparation.
 *
 * Isole ici, et pas dans le service, pour une raison precise : c'est la seule
 * requete de tout le module qui passe par du SQL BRUT, donc la seule qui
 * n'est PAS protegee par `TenantPrisma`. Un fichier a part rend cette
 * exception visible plutot que noyee au milieu de quinze methodes scopees.
 *
 * ═══ LA REGLE DE FER ═══
 * Cette requete AGREGE, elle ne fusionne rien. Aucun `RepairOrder` n'est
 * modifie, aucun n'est supprime : chaque episode garde sa ligne. La liste est
 * de l'historique d'exploitation et du contexte d'apprentissage — ce qui s'y
 * trouve doit y rester.
 *
 * La preuve n'est pas dans un commentaire : la reponse porte `totalOrders`,
 * et `somme(groups[].count) === totalOrders` est verifiable a CHAQUE appel,
 * pas seulement en test.
 */

export interface GroupedOrdersFilters {
  status?: string;
  priority?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface OrderGroup {
  machine: { id: string; name: string; zone: string | null };
  count: number;
  highestPriority: string;
  latestCreatedAt: Date;
  latestPreview: string | null;
  latestErrorCode: string | null;
}

export interface GroupedOrdersPage {
  groups: OrderGroup[];
  page: number;
  pageSize: number;
  totalGroups: number;
  /** Somme des `count`. Rend la reconciliation verifiable a chaque reponse. */
  totalOrders: number;
}

/**
 * La societe effective d'une lecture — LA frontiere tenant de cette requete.
 *
 * `$queryRaw` echappe entierement a `TenantPrisma` : l'extension n'intercepte
 * que `query.$allModels.$allOperations`, et une requete brute n'est pas une
 * operation de modele. Ce filtre est donc la SEULE chose qui empeche une
 * societe de compter les ordres d'une autre.
 *
 * D'ou une fonction qui LEVE plutot que de renvoyer « pas de filtre » : il
 * doit etre impossible d'obtenir accidentellement une requete non bornee. Ce
 * projet a deja connu ce defaut sur le chemin d'ingestion (resolution par nom
 * sans filtre societe) ; on n'en fabrique pas le jumeau en lecture.
 */
export const requireCompanyScope = (
  user: AuthUser,
  companyId?: string,
): string | null => {
  if (user.role !== 'SUPER_ADMIN') {
    if (!user.companyId) throw new ForbiddenException('Compte sans societe rattachee');
    // Refus explicite plutot que resultat vide : une requete qui demande ce
    // qu'elle n'a pas le droit d'avoir doit echouer bruyamment.
    if (companyId && companyId !== user.companyId) {
      throw new ForbiddenException('Action hors de votre societe');
    }
    return user.companyId;
  }
  // Seul cas ou `null` est legitime : le proprietaire de la plateforme, sans
  // societe selectionnee, regarde tout.
  return companyId ?? null;
};

/**
 * Predicat de filtrage — PARTAGE entre l'agregat et le total.
 *
 * Un seul endroit ou il s'ecrit, donc un seul endroit ou il peut etre faux.
 * C'est ce qui rend la reconciliation vraie PAR CONSTRUCTION et non par
 * coincidence : les deux requetes ne peuvent pas diverger puisqu'elles lisent
 * la meme clause.
 */
const filterClause = (
  companyId: string | null,
  filters: GroupedOrdersFilters,
): Prisma.Sql => {
  const status = filters.status ?? null;
  const priority = filters.priority ?? null;
  const search = filters.search?.trim() || null;
  return Prisma.sql`
    FROM "RepairOrder" r
    JOIN "Machine" m ON m.id = r."machineId"
    WHERE (${companyId}::text IS NULL OR m."companyId" = ${companyId})
      AND (${status}::text IS NULL OR r.status::text = ${status})
      AND (${priority}::text IS NULL OR r.priority::text = ${priority})
      AND (${search}::text IS NULL
           OR r.description ILIKE '%' || ${search} || '%'
           OR r."errorCode"  ILIKE '%' || ${search} || '%'
           OR m.name         ILIKE '%' || ${search} || '%'
           OR m.zone         ILIKE '%' || ${search} || '%')
  `;
};

interface GroupRow {
  machineId: string;
  name: string;
  zone: string | null;
  count: bigint;
  highestPriority: string;
  latestCreatedAt: Date;
  latestPreview: string | null;
  latestErrorCode: string | null;
}

/**
 * Construit la page groupee.
 *
 * `prisma` est le client BRUT, deliberement : utiliser le client tenant ici
 * donnerait l'impression d'une protection qui n'existe pas sur une requete
 * brute. Mieux vaut un client dont on sait qu'il ne filtre rien et un filtre
 * explicite, qu'un client « scope » qui ne l'est pas ici.
 */
export const buildGroupedOrdersPage = async (
  prisma: { $queryRaw: <T = unknown>(q: Prisma.Sql) => Promise<T> },
  companyId: string | null,
  filters: GroupedOrdersFilters,
): Promise<GroupedOrdersPage> => {
  const where = filterClause(companyId, filters);
  const offset = filters.page * filters.pageSize;

  const rows = await prisma.$queryRaw<GroupRow[]>(Prisma.sql`
    WITH filtered AS (
      SELECT r.id, r."machineId", r.priority, r."createdAt",
             r.description, r."errorCode", m.name, m.zone
      ${where}
    ),
    grouped AS (
      SELECT "machineId",
             COUNT(*)        AS count,
             -- MAX() NU sur l'enum, sans table de rang : Postgres ordonne les
             -- enums par ordre de DECLARATION, et RepairOrderPriority est
             -- declare LOW < MEDIUM < HIGH < CRITICAL — l'ordre technique EST
             -- donc l'ordre de severite. Verifie, et epingle par un test qui
             -- lit pg_enum : un futur ALTER TYPE ... ADD VALUE mal place
             -- casserait ce MAX() en silence.
             MAX(priority)   AS "highestPriority",
             MAX("createdAt") AS "latestCreatedAt"
      FROM filtered GROUP BY "machineId"
    )
    SELECT g."machineId", g.count, g."highestPriority", g."latestCreatedAt",
           m.name, m.zone,
           LEFT(l.description, 120) AS "latestPreview",
           l."errorCode"            AS "latestErrorCode"
    FROM grouped g
    JOIN "Machine" m ON m.id = g."machineId"
    -- LATERAL : le dernier ordre DU JEU FILTRE, pas le dernier tout court.
    -- Sans cela, chercher vibration afficherait l'apercu d'un ordre de
    -- surcourant — un resultat qui ne correspond pas a la recherche.
    LEFT JOIN LATERAL (
      SELECT f.description, f."errorCode"
      FROM filtered f
      WHERE f."machineId" = g."machineId"
      ORDER BY f."createdAt" DESC
      LIMIT 1
    ) l ON true
    ORDER BY g."highestPriority" DESC, g."latestCreatedAt" DESC
    LIMIT ${filters.pageSize} OFFSET ${offset}
  `);

  // Totaux sur l'ENSEMBLE filtre, pas sur la page : `totalOrders` doit se
  // reconcilier avec la vue plate sous les memes filtres, ce qui n'aurait
  // aucun sens s'il ne comptait que 25 machines.
  const [totals] = await prisma.$queryRaw<{ groups: bigint; orders: bigint }[]>(Prisma.sql`
    SELECT COUNT(DISTINCT r."machineId") AS groups, COUNT(*) AS orders
    ${where}
  `);

  return {
    groups: rows.map((r) => ({
      machine: { id: r.machineId, name: r.name, zone: r.zone },
      // `COUNT(*)` revient en BIGINT, donc en `bigint` JS — que `JSON.stringify`
      // refuse de serialiser (TypeError). La conversion n'est pas cosmetique.
      count: Number(r.count),
      highestPriority: r.highestPriority,
      latestCreatedAt: r.latestCreatedAt,
      latestPreview: r.latestPreview,
      latestErrorCode: r.latestErrorCode,
    })),
    page: filters.page,
    pageSize: filters.pageSize,
    totalGroups: Number(totals?.groups ?? 0),
    totalOrders: Number(totals?.orders ?? 0),
  };
};
