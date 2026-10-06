import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { AuthUser } from '../auth/auth-user';
import { companyIdScope } from '../auth/company-read-scope';
import { resolveCompanyFilter } from '../auth/company-scope';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { CacheService } from '../cache/cache.service';
import { bucketTime, cacheKey, readScopeKey } from '../cache/cache-key';

/** Agregat de tableau de bord : 30 s de fraicheur, aucune invalidation. */
const SUMMARY_TTL_SEC = 30;

export interface DowntimeQuery {
  from: Date;
  to: Date;
  machineId?: string;
  companyId?: string;
}

/**
 * Combien de temps les machines n'ont pas produit, et pourquoi.
 *
 * ═══ POURQUOI CE N'EST PAS UNE EXTENSION DE `getKpis` ═══
 *
 * L'indicateur « Temps d'arrêt » affiché aujourd'hui vaut
 * `Σ(RepairOrder.resolvedAt − createdAt)` : c'est la latence de traitement des
 * ordres, pas l'arrêt des machines. Une machine arrêtée une nuit sans ticket y
 * compte pour zéro ; un ticket resté ouvert sur une machine qui tourne y compte
 * pour une nuit.
 *
 * Le redéfinir en place changerait un chiffre affiché sur deux écrans sans que
 * personne puisse dire quelle définition il regarde. **Les deux coexistent,
 * sous des noms différents**, jusqu'à ce que le nouveau soit établi.
 */
@Injectable()
export class DowntimeService {
  // TENANT_PRISMA et non `PrismaService`. Le client brut voit TOUTES les
  // societes : `spans()` et `current()` rendaient donc les periodes d'autres
  // usines a tout role non-SUPER_ADMIN, parce que `companyIdScope` renvoie `{}`
  // pour eux — il SUPPOSE que l'extension a deja filtre, ce qui n'etait pas le
  // cas ici. `MachineStateSpan` est bien declare dans `SCOPED_MODELS` ; il
  // manquait seulement le client qui applique la regle.
  constructor(
    @Inject(TENANT_PRISMA) private readonly prisma: TenantPrisma,
    private readonly cache: CacheService,
  ) {}

  /**
   * La societe a injecter dans le SQL BRUT.
   *
   * `$queryRaw` contourne entierement l'extension de cloisonnement : pour ces
   * deux agregations, ce filtre est la SEULE protection. Et `companyIdScope`
   * ne convient pas — il rend `{}` pour un role tenant, ce qui produisait une
   * requete SANS clause `companyId`, donc un total inter-societes.
   *
   * `resolveCompanyFilter` est appele pour son EFFET DE BORD : il refuse (403)
   * un `companyId` explicite hors de la societe de l'appelant. Le retour, lui,
   * ne suffit pas, d'ou la resolution explicite qui suit.
   */
  private rawCompanyId(user: AuthUser | undefined, explicit: string | undefined): string | null {
    if (user === undefined) return explicit ?? null;
    resolveCompanyFilter(user, explicit);
    // Un SUPER_ADMIN sans selection lit legitimement toutes les societes ;
    // tout autre role est epingle a la sienne (invariant de `AuthUser`).
    if (user.role === 'SUPER_ADMIN') return explicit ?? null;
    return user.companyId;
  }

  /**
   * Le résumé, avec ce qu'il ne sait pas.
   *
   * `unobservedSec` n'est jamais nul par construction, et c'est le point : sur
   * les données actuelles, 48 % de la période n'est couverte par aucune
   * période — 18 coupures de télémétrie totalisant 55,9 h sur 116,8 h. Un
   * graphique qui totalise 100 % de la période cacherait le fait le plus
   * important du jeu.
   *
   * Les DEUX disponibilités sont rendues, jamais une seule. Elles diffèrent
   * d'un facteur proche de 2 sur des données réelles : c'est la différence
   * entre « 97 % disponible » et « 52 % disponible », et laisser le lecteur
   * croire qu'il n'y en a qu'une, c'est choisir à sa place.
   */
  /*
   * DÉCOUPAGE AUX BORNES — vérifié contre PostgreSQL, pas raisonné.
   *
   * Fenêtre du 10 au 20 janvier, périodes synthétiques passées dans la clause
   * exacte ci-dessous :
   *
   *   entièrement dedans          retenue   →  2 j
   *   à cheval sur le début       retenue   →  2 j   (tronquée, pas entière)
   *   à cheval sur la fin         retenue   →  2 j   (tronquée)
   *   englobe toute la fenêtre    retenue   → 10 j   (la fenêtre, pas la période)
   *   entièrement avant / après   ÉCARTÉE   → −5 j si on la comptait
   *   EN COURS depuis avant       retenue   → 10 j   ← sans COALESCE : ZÉRO
   *
   * Les deux dernières lignes sont les seules qui comptent. Une période
   * entièrement hors fenêtre donne une durée NÉGATIVE : sans la clause WHERE,
   * elle SOUSTRAIRAIT du temps au total, silencieusement. Et une machine
   * arrêtée depuis trois jours afficherait zéro temps d'arrêt jusqu'à ce
   * qu'elle redémarre — le total le plus rassurant possible, au pire moment.
   */
  async summary(query: DowntimeQuery, user?: AuthUser) {
    return this.cache.wrap(
      cacheKey('downtime:summary', readScopeKey(user, query.companyId), {
        from: bucketTime(query.from, SUMMARY_TTL_SEC),
        to: bucketTime(query.to, SUMMARY_TTL_SEC),
        machineId: query.machineId,
      }),
      SUMMARY_TTL_SEC,
      () => this.loadSummary(query, user),
    );
  }

  private async loadSummary(query: DowntimeQuery, user?: AuthUser) {
    // `$queryRaw` CONTOURNE l'extension de cloisonnement tenant. Le `companyId`
    // doit donc être injecté ici, explicitement. C'est la seule protection.
    const companyId = this.rawCompanyId(user, query.companyId);

    const rows = await this.prisma.$queryRaw<
      Array<{ category: string; sec: number; spans: bigint }>
    >`
      SELECT
        "category"::text AS category,
        -- BORNES. Une periode a cheval sur from ou to doit etre TRONQUEE,
        -- pas comptee entiere ni perdue. Et COALESCE(endedAt, now()) : sans
        -- lui, une machine arretee depuis trois jours affiche ZERO temps
        -- d'arret jusqu'a ce qu'elle redemarre.
        SUM(EXTRACT(EPOCH FROM (
          LEAST(COALESCE("endedAt", now()), ${query.to}::timestamp)
          - GREATEST("startedAt", ${query.from}::timestamp)
        )))::float8 AS sec,
        COUNT(*) AS spans
      FROM "MachineStateSpan"
      WHERE "startedAt" < ${query.to}::timestamp
        AND COALESCE("endedAt", now()) > ${query.from}::timestamp
        ${companyId ? Prisma.sql`AND "companyId" = ${companyId}` : Prisma.empty}
        ${query.machineId ? Prisma.sql`AND "machineId" = ${query.machineId}` : Prisma.empty}
      GROUP BY 1
    `;

    const byCategory = rows.map((r) => ({
      category: r.category,
      sec: Math.max(0, Math.round(r.sec ?? 0)),
      spans: Number(r.spans),
    }));

    const sec = (name: string) => byCategory.find((c) => c.category === name)?.sec ?? 0;
    const observedSec = byCategory.reduce((total, c) => total + c.sec, 0);
    const periodSec = Math.max(
      0,
      Math.round((query.to.getTime() - query.from.getTime()) / 1000),
    );
    const runningSec = sec('RUNNING');
    const telemetryLossSec = sec('TELEMETRY_LOSS');
    const measuredSec = observedSec - telemetryLossSec;

    return {
      periodSec,
      observedSec,
      /**
       * Le temps qu'AUCUNE période ne décrit : serveur arrêté, machine jamais
       * vue, trou entre une reprise au démarrage et la période suivante. Ce
       * n'est ni de la marche ni de l'arrêt, et le présenter comme l'un des
       * deux serait une invention.
       */
      unobservedSec: Math.max(0, periodSec - observedSec),
      byCategory,
      byReason: await this.byReason(query, companyId),
      /** Sur le temps réellement mesuré, hors périodes où l'on ne voyait rien. */
      availabilityObserved: measuredSec > 0 ? runningSec / measuredSec : null,
      /** Sur l'horloge murale. Toute heure non observée compte contre. */
      availabilityWallClock: periodSec > 0 ? runningSec / periodSec : null,
    };
  }

  /**
   * La répartition par motif.
   *
   * La réponse du technicien est lue par JOINTURE sur `validationRequestId`,
   * jamais recopiée sur la période. Une copie pourrait diverger de l'original ;
   * une jointure sur une colonne `@unique` ne le peut pas.
   */
  private async byReason(query: DowntimeQuery, companyId: string | null) {
    const rows = await this.prisma.$queryRaw<
      Array<{ source: string | null; code: string | null; sec: number; spans: bigint }>
    >`
      SELECT
        s."reasonSource"::text AS source,
        COALESCE(s."reasonCode", v."answer") AS code,
        SUM(EXTRACT(EPOCH FROM (
          LEAST(COALESCE(s."endedAt", now()), ${query.to}::timestamp)
          - GREATEST(s."startedAt", ${query.from}::timestamp)
        )))::float8 AS sec,
        COUNT(*) AS spans
      FROM "MachineStateSpan" s
      LEFT JOIN "ValidationRequest" v ON v."id" = s."validationRequestId"
      WHERE s."category" <> 'RUNNING'
        AND s."startedAt" < ${query.to}::timestamp
        AND COALESCE(s."endedAt", now()) > ${query.from}::timestamp
        ${companyId ? Prisma.sql`AND s."companyId" = ${companyId}` : Prisma.empty}
        ${query.machineId ? Prisma.sql`AND s."machineId" = ${query.machineId}` : Prisma.empty}
      GROUP BY 1, 2
      ORDER BY 3 DESC
    `;
    return rows.map((r) => ({
      reasonSource: r.source,
      reasonCode: r.code,
      sec: Math.max(0, Math.round(r.sec ?? 0)),
      spans: Number(r.spans),
    }));
  }

  /** Les périodes brutes, pour un futur affichage en bandes. */
  async spans(query: DowntimeQuery, user?: AuthUser, limit = 200) {
    const scope = companyIdScope(user, query.companyId);
    return this.prisma.machineStateSpan.findMany({
      where: {
        ...scope,
        ...(query.machineId ? { machineId: query.machineId } : {}),
        startedAt: { lt: query.to },
        OR: [{ endedAt: null }, { endedAt: { gt: query.from } }],
      },
      orderBy: { startedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 1000),
      include: {
        machine: { select: { name: true } },
        // Pas de `validationRequest` : la relation n'existe pas dans le schema,
        // le lien est volontairement un identifiant nu pour ne pas creer une
        // dependance de `MachineStateSpan` vers `ValidationRequest`.
      },
    });
  }

  /** L'état courant d'une machine : la période ouverte, s'il y en a une. */
  async current(machineId: string, user?: AuthUser) {
    // LA MACHINE DOIT ETRE VISIBLE avant qu'on parle de son etat.
    //
    // Sans ce controle, une machine d'une autre societe rendait exactement la
    // meme reponse qu'une machine sans periode ouverte — `span: null` — et
    // l'appelant ne pouvait pas distinguer « rien a signaler » de « question
    // interdite ». La lecture passe par TenantPrisma, donc elle ne trouve que
    // ce que l'appelant a le droit de voir.
    const machine = await this.prisma.machine.findFirst({
      where: { id: machineId },
      select: { id: true },
    });
    if (machine === null) throw new NotFoundException('Machine introuvable');

    const span = await this.prisma.machineStateSpan.findFirst({
      where: { ...companyIdScope(user), machineId, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    if (span === null) {
      // Aucune période ouverte n'est un ÉTAT, pas une erreur : la machine n'a
      // jamais émis, ou la reprise au démarrage a fermé sa période sans en
      // rouvrir. Rendre 404 laisserait croire que la machine n'existe pas.
      return { machineId, span: null, sinceSec: null };
    }
    return {
      machineId,
      span,
      sinceSec: Math.round((Date.now() - span.startedAt.getTime()) / 1000),
    };
  }
}
