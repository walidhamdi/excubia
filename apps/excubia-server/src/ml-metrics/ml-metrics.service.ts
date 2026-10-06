import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';

import type { AuthUser } from '../auth/auth-user';
import type { MlScoringMode } from '../config/configuration';
import { companyIdScope } from '../auth/company-read-scope';
import { resolveCompanyFilter } from '../auth/company-scope';
import { MlSidecarClient } from '../ml/ml-sidecar.client';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { CacheService } from '../cache/cache.service';
import { bucketTime, cacheKey, readScopeKey } from '../cache/cache-key';

/**
 * `accuracy` enchaine quatre agregations SQL et un appel au sidecar. Le
 * tableau de bord le recharge a chaque affichage : une minute de fraicheur
 * suffit a un indicateur de sante du modele.
 */
const ACCURACY_TTL_SEC = 60;

export interface MlMetricsQuery {
  from: Date;
  to: Date;
  machineId?: string;
  companyId?: string;
}

/** Fenetres sans score comptees par `status()` : les 15 dernieres minutes. */
const UNSCORED_WINDOW_MS = 15 * 60_000;

/** Combien de tranches dans l'histogramme des scores. */
const HISTOGRAM_BUCKETS = 20;

interface VersionRow {
  modelVersion: string | null;
  scored: number;
  alerts: number;
  machines: number;
  first_window: Date | null;
  last_window: Date | null;
  threshold: number | null;
  p50: number | null;
  p90: number | null;
  p99: number | null;
  min_score: number | null;
  max_score: number | null;
}

interface BucketRow {
  modelVersion: string | null;
  lo: number;
  hi: number;
  bucket: number;
  count: number;
}

interface DayRow {
  day: string;
  scored: number;
  alerts: number;
}

interface EpisodeRow {
  label: string | null;
  status: string;
  /** `CURRENT` = ouvert par le detecteur a seuils · `ML_CURRENT` = par le modele. */
  metric: string;
  window_start: Date;
  first_alert: Date | null;
}

/**
 * La sante du modele ML, mesuree sur ce qui est REELLEMENT en base.
 *
 * ═══ POURQUOI IL N'Y A PAS D'« EXACTITUDE » ICI ═══
 *
 * Le chiffre flatteur existe, et il est trompeur. Le harnais hors-ligne
 * (`ml-research/demo_pipeline/fault_harness.py`) mesure 93,8 % d'exactitude sur
 * trois episodes injectes — pour un RAPPEL de 4,3 %. Les 93,8 % sont presque
 * entierement des vrais negatifs : sur un flux ou les fenetres en defaut sont
 * rarissimes, l'exactitude mesure la RARETE DU DEFAUT, pas la qualite du
 * detecteur. Le manifest du modele le dit lui-meme : « no labels, no fault
 * episodes, therefore NO recall or precision figure exists for this model ».
 *
 * Ce service rend donc trois familles de chiffres, et NOMME ce qu'elles valent :
 *
 *   1. CALIBRATION — taux d'alerte observe contre le budget de conception
 *      (`1 - alert_quantile`, soit 0,1 % a p99.9). Toujours calculable, sans etiquette.
 *   2. DISTRIBUTION — percentiles et histogramme des scores, contre le seuil.
 *   3. EPISODES ETIQUETES — rappel sur les `ValidationRequest` que des humains
 *      ont tranchees. Voir la mise en garde de `episodes()`.
 */
@Injectable()
export class MlMetricsService {
  private readonly enabled: boolean;
  private readonly mode: MlScoringMode;

  constructor(
    @Inject(TENANT_PRISMA) private readonly prisma: TenantPrisma,
    private readonly sidecar: MlSidecarClient,
    config: ConfigService,
    private readonly cache: CacheService,
  ) {
    this.enabled = config.get<boolean>('ml.enabled') ?? false;
    this.mode = config.get<MlScoringMode>('ml.mode') ?? 'shadow';
  }

  async accuracy(query: MlMetricsQuery, user: AuthUser) {
    return this.cache.wrap(
      cacheKey('ml:accuracy', readScopeKey(user, query.companyId), {
        from: bucketTime(query.from, ACCURACY_TTL_SEC),
        to: bucketTime(query.to, ACCURACY_TTL_SEC),
        machineId: query.machineId,
      }),
      ACCURACY_TTL_SEC,
      () => this.loadAccuracy(query, user),
    );
  }

  private async loadAccuracy(query: MlMetricsQuery, user: AuthUser) {
    const companyId = this.rawCompanyId(user, query.companyId);
    const meta = await this.sidecar.meta();

    const [coverage, versions, alertRateByDay, episodes] = await Promise.all([
      this.coverage(query, user),
      this.versions(query, companyId),
      this.alertRateByDay(query, companyId),
      this.episodes(query, companyId),
    ]);

    const alertQuantile = meta?.alert_quantile ?? null;

    return {
      /**
       * `ML_SCORING_ENABLED` est FAUX par defaut. Le distinguer d'un taux
       * d'alerte nul est tout l'enjeu : « 0 % d'alertes » se lit comme un
       * detecteur parfaitement calme, alors que rien ne tourne.
       */
      enabled: this.enabled,
      /**
       * Ce que le drapeau du modele DECLENCHE aujourd'hui — RENDU, jamais
       * suppose par l'affichage. Un ecran qui afficherait « SHADOW » en dur
       * continuerait de rassurer le lendemain de la promotion en `active`,
       * c'est-a-dire au seul moment ou la question compte.
       */
      mode: this.mode,
      window: { from: query.from.toISOString(), to: query.to.toISOString() },
      model: meta
        ? {
            version: meta.model_version,
            algorithm: meta.model ?? null,
            sensor: meta.sensor ?? null,
            threshold: meta.threshold ?? null,
            alertQuantile,
            /** Le budget de fausses alertes que le seuil VISAIT, par construction. */
            expectedAlertRate: alertQuantile === null ? null : 1 - alertQuantile,
            trainedOn: meta.trained_on ?? null,
            provenanceWarning: meta.provenance_warning ?? null,
            /** Injections synthetiques. PAS un rappel — la prose le dit. */
            measuredDetection: meta.measured_detection ?? null,
            nTrainWindows: meta.n_train_windows ?? null,
            nEvalWindows: meta.n_eval_windows ?? null,
          }
        : null,
      /** `false` quand le sidecar n'a pas repondu : inconnu, pas « en panne ». */
      sidecarReachable: meta !== null,
      coverage,
      versions,
      alertRateByDay,
      episodes,
    };
  }

  /**
   * Le `companyId` a injecter dans les requetes BRUTES.
   *
   * `$queryRaw` CONTOURNE l'extension de cloisonnement tenant, exactement comme
   * dans `DowntimeService`. `companyIdScope` ne suffit donc pas : il rend `{}`
   * pour un role tenant, en comptant sur TenantPrisma — qui n'est pas la. On
   * resout la societe pour TOUS les roles, et on echoue ferme plutot que de
   * lancer une requete non filtree.
   */
  /**
   * Le modele IA est-il lie, et repond-il ? — pour la page Sante systeme.
   *
   * Trois sources, parce qu'aucune ne suffit seule :
   *   - le sidecar lui-meme (`/health` + un score de test), MAINTENANT ;
   *   - le disjoncteur du chemin de scoring : ouvert = scoring reel en pause ;
   *   - le flux en base : le dernier score reel, et les fenetres ecrites SANS
   *     score depuis 15 min — la trace d'une panne vue par le pipeline.
   *
   * Les fenetres `BOOTSTRAP` sont exclues du compte : elles n'ont pas de score
   * par construction (aucune baseline gelee), pas a cause d'une panne.
   */
  async status(user: AuthUser, companyId?: string) {
    const scope = companyIdScope(user, companyId);
    const since = new Date(Date.now() - UNSCORED_WINDOW_MS);

    const [sidecar, lastScored, unscoredRecent] = await Promise.all([
      this.sidecar.status(),
      this.prisma.mlWindowScore.findFirst({
        where: { ...scope, anomalyScore: { not: null } },
        orderBy: { windowEnd: 'desc' },
        select: { windowEnd: true },
      }),
      this.prisma.mlWindowScore.count({
        where: {
          ...scope,
          anomalyScore: null,
          mode: { not: 'BOOTSTRAP' },
          windowEnd: { gte: since },
        },
      }),
    ]);

    return {
      /** Faux : le pipeline n'appelle pas le sidecar, quel que soit son etat. */
      scoringEnabled: this.enabled,
      mode: this.mode,
      sidecar,
      breaker: this.sidecar.breaker(),
      lastScoredWindowAt: lastScored?.windowEnd.toISOString() ?? null,
      unscoredWindows: {
        count: unscoredRecent,
        sinceMinutes: UNSCORED_WINDOW_MS / 60_000,
      },
    };
  }

  private rawCompanyId(user: AuthUser, explicit?: string): string | null {
    // Leve 403 si un role tenant designe une societe etrangere.
    const scope = resolveCompanyFilter(user, explicit) as { companyId?: string };
    if (user.role === 'SUPER_ADMIN') return scope.companyId ?? null;
    if (!user.companyId) {
      throw new ForbiddenException('Contexte tenant invalide');
    }
    return user.companyId;
  }

  /** Le filtre commun a toutes les requetes brutes sur le flux de scores. */
  private scoreFilters(query: MlMetricsQuery, companyId: string | null) {
    return Prisma.sql`
      "windowStart" >= ${query.from}::timestamp
      AND "windowStart" < ${query.to}::timestamp
      ${companyId ? Prisma.sql`AND "companyId" = ${companyId}` : Prisma.empty}
      ${query.machineId ? Prisma.sql`AND "machineId" = ${query.machineId}` : Prisma.empty}
    `;
  }

  /**
   * Ce que le pipeline a reussi a scorer, et ce qu'il a manque.
   *
   * Passe par le client Prisma — donc par TenantPrisma, qui borne desormais
   * `MlWindowScore`. `companyIdScope` ne traduit ici que le selecteur de
   * societe du SUPER_ADMIN.
   */
  private async coverage(query: MlMetricsQuery, user: AuthUser) {
    const where = {
      windowStart: { gte: query.from, lt: query.to },
      ...companyIdScope(user, query.companyId),
      ...(query.machineId ? { machineId: query.machineId } : {}),
    };

    const [byMode, scoredWindows] = await Promise.all([
      this.prisma.mlWindowScore.groupBy({
        by: ['mode'],
        where,
        _count: { _all: true },
      }),
      this.prisma.mlWindowScore.count({
        where: { ...where, anomalyScore: { not: null } },
      }),
    ]);

    const totalWindows = byMode.reduce((n, row) => n + row._count._all, 0);
    const bootstrapWindows =
      byMode.find((row) => row.mode === 'BOOTSTRAP')?._count._all ?? 0;

    return {
      totalWindows,
      scoredWindows,
      /** Amorcage : aucune baseline gelee, donc aucun score possible. */
      bootstrapWindows,
      /**
       * Fenetres ecrites SANS score alors qu'elles etaient scorables : le
       * sidecar etait injoignable et le pipeline a echoue FERME. Un trou avoue.
       */
      unscoredWindows: Math.max(0, totalWindows - scoredWindows - bootstrapWindows),
      scoredRate: totalWindows > 0 ? scoredWindows / totalWindows : null,
      byMode: byMode.map((row) => ({ mode: row.mode, windows: row._count._all })),
    };
  }

  /**
   * Un bloc par version de modele, pour que l'ancienne et la nouvelle se
   * comparent sur la meme periode.
   *
   * `modelVersion` est NULLABLE et le reste ici : une fenetre ecrite pendant
   * une panne du sidecar n'appartient a aucune version. La replier sur la
   * version courante inventerait une provenance.
   */
  private async versions(query: MlMetricsQuery, companyId: string | null) {
    const filters = this.scoreFilters(query, companyId);

    const rows = await this.prisma.$queryRaw<VersionRow[]>`
      SELECT
        "modelVersion",
        COUNT(*)::int AS scored,
        COUNT(*) FILTER (WHERE "alert")::int AS alerts,
        COUNT(DISTINCT "machineId")::int AS machines,
        MIN("windowStart") AS first_window,
        MAX("windowStart") AS last_window,
        -- Constant a l'interieur d'une version : le seuil est lu dans le
        -- manifest, jamais dans l'environnement.
        MAX("threshold")::float8 AS threshold,
        percentile_cont(0.5)  WITHIN GROUP (ORDER BY "anomalyScore")::float8 AS p50,
        percentile_cont(0.9)  WITHIN GROUP (ORDER BY "anomalyScore")::float8 AS p90,
        percentile_cont(0.99) WITHIN GROUP (ORDER BY "anomalyScore")::float8 AS p99,
        MIN("anomalyScore")::float8 AS min_score,
        MAX("anomalyScore")::float8 AS max_score
      FROM "MlWindowScore"
      WHERE ${filters}
        -- NULL = sidecar injoignable, PAS un score de zero. L'inclure tirerait
        -- toutes les statistiques vers le bas sans que rien ne le signale.
        AND "anomalyScore" IS NOT NULL
      GROUP BY 1
      ORDER BY scored DESC
    `;

    const buckets = await this.histogram(query, companyId);

    return rows.map((row) => ({
      modelVersion: row.modelVersion,
      scoredWindows: row.scored,
      alerts: row.alerts,
      alertRate: row.scored > 0 ? row.alerts / row.scored : null,
      threshold: row.threshold,
      machines: row.machines,
      firstWindow: row.first_window?.toISOString() ?? null,
      lastWindow: row.last_window?.toISOString() ?? null,
      scoreDistribution: {
        p50: row.p50,
        p90: row.p90,
        p99: row.p99,
        min: row.min_score,
        max: row.max_score,
        buckets: buckets
          .filter((bucket) => bucket.modelVersion === row.modelVersion)
          .map((bucket) => {
            const width = (bucket.hi - bucket.lo) / HISTOGRAM_BUCKETS;
            return {
              from: bucket.lo + width * (bucket.bucket - 1),
              to: bucket.lo + width * bucket.bucket,
              count: bucket.count,
            };
          }),
      },
    }));
  }

  /** L'histogramme des scores, par version, sur l'etendue propre a chacune. */
  private async histogram(query: MlMetricsQuery, companyId: string | null) {
    const filters = this.scoreFilters(query, companyId);

    return this.prisma.$queryRaw<BucketRow[]>`
      WITH scored AS (
        SELECT "modelVersion", "anomalyScore"
        FROM "MlWindowScore"
        WHERE ${filters} AND "anomalyScore" IS NOT NULL
      ),
      bounds AS (
        SELECT
          "modelVersion",
          MIN("anomalyScore")::float8 AS lo,
          -- L'epsilon evite DEUX pieges de width_bucket : la borne haute
          -- tomberait dans la tranche n+1, et lo = hi (toutes les fenetres au
          -- meme score) est une erreur PostgreSQL.
          (MAX("anomalyScore") + 1e-9)::float8 AS hi
        FROM scored GROUP BY 1
      )
      SELECT
        s."modelVersion",
        b.lo,
        b.hi,
        -- Le ::int sur le nombre de tranches n'est PAS decoratif. Prisma lie
        -- un nombre JS en bigint, et la signature
        -- width_bucket(float8, float8, float8, bigint) n'existe pas : sans le
        -- cast, la requete echoue en 42883 a l'EXECUTION, jamais a la
        -- compilation, et seule une base repond la verite la-dessus.
        --
        -- (Pas de backticks dans ce commentaire : il vit dans un gabarit
        -- JavaScript, ou le premier backtick fermerait la chaine.)
        width_bucket(s."anomalyScore", b.lo, b.hi, ${HISTOGRAM_BUCKETS}::int)::int AS bucket,
        COUNT(*)::int AS count
      FROM scored s
      -- IS NOT DISTINCT FROM, et non une egalite : la version NULL doit se
      -- joindre a elle-meme, ce qu'un = SQL ne fait jamais.
      JOIN bounds b ON b."modelVersion" IS NOT DISTINCT FROM s."modelVersion"
      GROUP BY 1, 2, 3, 4
      ORDER BY 1, 4
    `;
  }

  /** Le taux d'alerte jour par jour : une derive se voit, un cumul la cache. */
  private async alertRateByDay(query: MlMetricsQuery, companyId: string | null) {
    const filters = this.scoreFilters(query, companyId);

    const rows = await this.prisma.$queryRaw<DayRow[]>`
      SELECT
        to_char(date_trunc('day', "windowStart"), 'YYYY-MM-DD') AS day,
        COUNT(*)::int AS scored,
        COUNT(*) FILTER (WHERE "alert")::int AS alerts
      FROM "MlWindowScore"
      WHERE ${filters} AND "anomalyScore" IS NOT NULL
      GROUP BY 1
      ORDER BY 1
    `;

    return rows.map((row) => ({
      day: row.day,
      scored: row.scored,
      alerts: row.alerts,
      alertRate: row.scored > 0 ? row.alerts / row.scored : null,
    }));
  }

  /**
   * Le rapprochement avec les ETIQUETTES humaines.
   *
   * `ValidationRequest` est la seule table qui porte une verite terrain :
   * `kind = FAULT_REAL`, `label ∈ {REAL_FAULT, FALSE_ALARM}`, avec la fenetre
   * capteurs (`metric`, `windowStart`, `windowEnd`) — le schema dit que ce sont
   * ces trois colonnes « qui rendent la reponse exploitable pour
   * l'apprentissage ».
   *
   * ═══ DEUX PROVENANCES, QUI NE MESURENT PAS LA MEME CHOSE ═══
   *
   * `metric` dit QUI a ouvert l'episode, et la passerelle reserve `ML_CURRENT`
   * exactement pour ca, « alors qu'on veut pouvoir les COMPARER » :
   *
   *   - `CURRENT`    — ouvert par le DETECTEUR A SEUILS. Verite terrain
   *     INDEPENDANTE du modele : on peut demander si le modele a vu la meme
   *     chose, et avec quelle avance. Donne un RAPPEL.
   *   - `ML_CURRENT` — ouvert par le MODELE lui-meme, en mode actif. L'humain
   *     y repond sur une alerte du modele : c'est un retour direct sur ses
   *     positifs. Donne une PRECISION.
   *
   * ═══ CE QUI RESTE HORS DE PORTEE, ET POURQUOI ═══
   *
   * Le rappel ci-dessous est CONDITIONNEL au declenchement de la regle : il
   * n'existe d'etiquette de type `CURRENT` que la ou la regle a deja parle. Ce
   * n'est pas le rappel du modele sur l'ensemble des pannes.
   *
   * L'EXACTITUDE n'est jamais calculable : elle demanderait les vrais negatifs,
   * c'est-a-dire une etiquette sur chaque fenetre saine. C'est precisement le
   * chiffre qui vaut 93,8 % hors ligne pour un rappel de 4,3 %.
   *
   * `notComputable` est donc CALCULE et non ecrit en dur : le jour ou des
   * episodes du modele sont etiquetes, la precision sort de la liste d'elle-meme.
   */
  private async episodes(query: MlMetricsQuery, companyId: string | null) {
    const rows = await this.prisma.$queryRaw<EpisodeRow[]>`
      SELECT
        v."label"::text  AS label,
        v."status"::text AS status,
        v."metric"::text AS metric,
        v."windowStart"  AS window_start,
        MIN(s."windowStart") FILTER (WHERE s."alert") AS first_alert
      FROM "ValidationRequest" v
      LEFT JOIN "MlWindowScore" s
        ON  s."machineId" = v."machineId"
        -- Les deux metriques decrivent le MEME signal physique : le flux de
        -- scores est toujours ecrit en CURRENT, alors qu'un episode ouvert par
        -- le modele porte ML_CURRENT. Sans ce repliement, les episodes du
        -- modele ne se joindraient jamais a leurs propres scores.
        AND s."sensorType" = CASE
              WHEN v."metric" = 'ML_CURRENT' THEN 'CURRENT'::"SensorType"
              ELSE v."metric"
            END
        -- Chevauchement, avec deux heures de retour en arriere pour mesurer
        -- l'AVANCE : c'est l'ordre de grandeur de la rampe d'usure de roulement
        -- (+2,5 A sur 2 h), le cas qui justifie le modele.
        AND s."windowStart" < COALESCE(v."windowEnd", now())
        AND s."windowEnd"   > v."windowStart" - interval '2 hours'
      WHERE v."kind" = 'FAULT_REAL'
        -- COALESCE : un episode EN COURS a un windowEnd nul, et disparaitrait.
        AND v."windowStart" < ${query.to}::timestamp
        AND COALESCE(v."windowEnd", now()) > ${query.from}::timestamp
        ${companyId ? Prisma.sql`AND v."companyId" = ${companyId}` : Prisma.empty}
        ${query.machineId ? Prisma.sql`AND v."machineId" = ${query.machineId}` : Prisma.empty}
      GROUP BY v."id", v."label", v."status", v."metric", v."windowStart"
    `;

    const labelled = rows.filter((row) => row.label !== null);
    const byRule = labelled.filter((row) => row.metric !== 'ML_CURRENT');
    const byModel = labelled.filter((row) => row.metric === 'ML_CURRENT');

    const realFaults = byRule.filter((row) => row.label === 'REAL_FAULT');
    const detected = realFaults.filter((row) => row.first_alert !== null);
    const ruleFalseAlarms = byRule.filter((row) => row.label === 'FALSE_ALARM');

    const modelReal = byModel.filter((row) => row.label === 'REAL_FAULT');
    const modelFalse = byModel.filter((row) => row.label === 'FALSE_ALARM');
    const modelJudged = modelReal.length + modelFalse.length;

    // SIGNEE : positive = le ML a parle AVANT que la regle n'ouvre l'episode.
    const leads = detected
      .map(
        (row) =>
          (row.window_start.getTime() - (row.first_alert as Date).getTime()) / 60_000,
      )
      .sort((a, b) => a - b);

    const notComputable = ['accuracy'];
    if (modelJudged === 0) notComputable.unshift('precision');
    if (realFaults.length === 0 || modelJudged === 0) notComputable.push('f1');

    return {
      labelledEpisodes: labelled.length,
      /**
       * Episodes ouverts mais sans reponse. Les distinguer de « aucun episode »
       * change ce qu'il faut faire : attendre les techniciens, ou constater
       * qu'il ne se passe rien.
       */
      pendingEpisodes: rows.filter((row) => row.status === 'PENDING').length,
      /** Ouverts par le detecteur A SEUILS — independants du modele. */
      rule: {
        labelled: byRule.length,
        realFaults: realFaults.length,
        detectedByModel: detected.length,
        recall: realFaults.length > 0 ? detected.length / realFaults.length : null,
        medianLeadTimeMin: median(leads),
        falseAlarms: ruleFalseAlarms.length,
        falseAlarmsAlsoFlagged: ruleFalseAlarms.filter((row) => row.first_alert !== null)
          .length,
      },
      /** Ouverts par le MODELE : retour direct sur ses propres positifs. */
      model: {
        labelled: byModel.length,
        realFaults: modelReal.length,
        falseAlarms: modelFalse.length,
        precision: modelJudged > 0 ? modelReal.length / modelJudged : null,
      },
      /**
       * CALCULE, pas ecrit en dur, et rendu DANS la charge utile — meme
       * principe que le `provenance_warning` du sidecar : ce qui consomme ce
       * service doit pouvoir decouvrir la limite sans lire un document.
       */
      notComputable,
      caveat:
        "Le rappel porte sur les episodes ouverts par le detecteur a seuils : il " +
        "est conditionnel a ce declenchement, et n'est pas le rappel du modele sur " +
        "l'ensemble des pannes. La precision n'existe que pour les episodes ouverts " +
        "par le modele lui-meme. L'exactitude n'est jamais calculable : elle " +
        "demanderait une etiquette sur chaque fenetre saine.",
    };
  }
}

/** Mediane, ou `null` sur une liste vide — jamais 0, qui serait une valeur. */
const median = (sorted: number[]): number | null => {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};
