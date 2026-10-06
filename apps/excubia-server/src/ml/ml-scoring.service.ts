import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { MlScoringMode } from '../config/configuration';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentWindowBuffer } from './current-window-buffer';
import { MlBaselineService } from './ml-baseline.service';
import { MlSidecarClient } from './ml-sidecar.client';
import { WINDOW_SECONDS, WindowStats, buildFeatureVector } from './window-features';

/** Machine minimale : c'est tout ce que la passerelle MQTT peut garantir. */
interface MachineRef {
  id: string;
  companyId: string;
  name?: string;
}

/**
 * Le verdict d'UNE fenetre fermee, rendu a l'appelant en mode ACTIF.
 *
 * Pourquoi un objet rendu plutot qu'un ordre cree ici : ce service ne doit
 * connaitre ni les ordres de reparation, ni la passerelle, ni le registre
 * d'episodes. Il dit ce que le modele a vu ; la passerelle — qui possede deja
 * le registre et la creation d'ordres — decide quoi en faire. `MlModule` garde
 * ainsi sa seule dependance (`PrismaModule`) et son unique export.
 */
export interface MlWindowVerdict {
  /** Le drapeau du modele, tel quel. `score > seuil`, rien de plus. */
  alert: boolean;
  anomalyScore: number;
  threshold: number;
  modelVersion: string;
  windowStart: Date;
  windowEnd: Date;
  /**
   * Duree de la fenetre, en secondes.
   *
   * Portee sur le verdict pour que l'appelant puisse raisonner sur la periode
   * couverte SANS importer les constantes du fenetrage — `MlModule` n'exporte
   * que ce service, et la passerelle n'a pas a connaitre `window-features`.
   *
   * Indispensable a la deduplication : `windowStart` est un horodatage
   * APPAREIL, alors que le registre d'episodes travaille en horloge serveur.
   * Les comparer serait un melange de bases de temps — l'ecart ingestion /
   * emission atteint 136,5 s ici, soit plus qu'une fenetre entiere.
   */
  windowSeconds: number;
  mean: number;
  deviation: number;
}

/**
 * Orchestration du scoring.
 *
 * Ce que ce service fait, dans les deux modes : bufferise, construit huit
 * features, appelle le sidecar, enregistre. C'est tout.
 *
 * Ce qu'il ne fait JAMAIS, quel que soit le mode, et la liste est le contrat :
 *   - aucune `ValidationRequest`,
 *   - aucun `RepairOrder`,
 *   - aucun changement de statut machine,
 *   - aucune incrementation de `shadowEventsCount` — ce compteur appartient au
 *     rodage des machines et le polluer corromprait une decision produit qui
 *     existe deja,
 *   - aucun contact avec le `FaultEpisodeRegistry` partage, dont l'etat est lu
 *     par `isFaulted(machineId, 'CURRENT')`.
 *
 * CE QUE LE MODE CHANGE, et c'est tout ce qu'il change :
 *   - `shadow` — `observeCurrent` rend un tableau VIDE. Personne en aval ne
 *     peut donc agir, meme par erreur.
 *   - `active` — il rend un verdict par fenetre scoree, et la ligne persistee
 *     porte `mode = 'ACTIVE'`. C'est la passerelle qui ouvre l'ordre.
 *
 * Le detecteur a seuils reste le chemin produit dans les deux cas. Ce service
 * s'ajoute et n'enleve rien — en particulier, il ne voit pas les capteurs
 * bloques, que seuls le seuil et la sonde de vie rattrapent.
 */
@Injectable()
export class MlScoringService implements OnModuleInit {
  private readonly logger = new Logger(MlScoringService.name);
  private readonly buffer = new CurrentWindowBuffer();
  private readonly enabled: boolean;
  /** Lu une fois au demarrage : une bascule est un redemarrage, pas une course. */
  private readonly mode: MlScoringMode;

  /** Lue une fois au demarrage, estampillee sur chaque ligne. */
  private modelVersion: string | null = null;

  /**
   * Appels au sidecar en cours, et leur plafond.
   *
   * Chaque machine ferme une fenetre toutes les 10 s, et rien ne bornait le
   * nombre d'appels simultanes : cent machines, c'est dix appels par seconde
   * vers un service Python a un seul worker, qui finit par tous les faire
   * expirer ensemble. Au plafond, la fenetre prend le chemin FAIL CLOSED
   * deja defini pour un sidecar injoignable — statistiques ecrites, score
   * nul — et n'ATTEND PAS : pas de file (BullMQ ou autre), parce qu'une
   * fenetre scoree en retard porte sur une chaine `delta_lag1` perimee.
   */
  private readonly maxInFlight: number;
  private inFlight = 0;
  /** Fenetres ecartees au plafond depuis le dernier journal. */
  private saturatedSinceLog = 0;
  private lastSaturationLog = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly baselines: MlBaselineService,
    private readonly sidecar: MlSidecarClient,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('ml.enabled') ?? false;
    this.mode = config.get<MlScoringMode>('ml.mode') ?? 'shadow';
    this.maxInFlight = config.get<number>('ml.maxConcurrent') ?? 8;
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.log(
        'scoring ML desactive (ML_SCORING_ENABLED absent ou != true) — ' +
          'aucune fenetre bufferisee, aucun appel emis',
      );
      return;
    }
    this.modelVersion = await this.sidecar.modelVersion();
    if (this.modelVersion === null) {
      this.logger.warn(
        'scoring ML actif mais le sidecar n’a pas repondu a /v1/meta — ' +
          'les fenetres seront enregistrees sans score jusqu’a ce qu’il reponde',
      );
    } else {
      this.logger.log(
        `scoring ML actif, modele ${this.modelVersion}, mode ${this.mode}` +
          (this.mode === 'active'
            ? ' — le drapeau du modele OUVRE des ordres de reparation'
            : ' — les scores sont enregistres, aucun ordre n’est ouvert'),
      );
    }
  }

  /**
   * Point d'entree, appele depuis la passerelle MQTT avec `void`.
   *
   * NE LEVE JAMAIS. Une promesse rejetee flottante fait tomber le processus
   * Node sous `unhandledRejection`, et cette methode est appelee sans `await`
   * precisement pour ne pas serialiser l'ingestion derriere un aller-retour
   * reseau de 2 s.
   */
  async observeCurrent(
    machine: MachineRef,
    payload: Record<string, unknown>,
    eventId?: string,
  ): Promise<MlWindowVerdict[]> {
    if (!this.enabled) return [];

    const verdicts: MlWindowVerdict[] = [];

    try {
      // HORODATAGE APPAREIL, jamais `createdAt`. L'ecart ingestion - emission
      // atteint 136,5 s sur ce systeme, soit davantage qu'un intervalle de
      // publication : `createdAt` rangerait des releves du mauvais cote d'une
      // frontiere de fenetre.
      const ts = Number(payload['timestamp']);
      const value = Number(payload['rms'] ?? payload['value']);

      const windows = this.buffer.push(machine.id, { ts, value });
      for (const window of windows) {
        const verdict = await this.handleWindow(machine, window, eventId);
        if (verdict !== null) verdicts.push(verdict);
      }
    } catch (error) {
      // Meilleur effort, comme `onEpisodeTransition` dans la passerelle : le
      // chemin ML ne doit jamais empecher la telemetrie d'etre enregistree.
      this.logger.error(
        `scoring ML ignore pour ${machine.name ?? machine.id} : ${String(error)}`,
      );
    }

    // Les verdicts deja calcules avant l'incident sont rendus : une fenetre
    // scoree est un fait acquis, et la taire ferait diverger l'etat d'episode
    // tenu en aval de ce que le modele a reellement vu.
    return verdicts;
  }

  /**
   * Traite une fenetre fermee. Rend un verdict SEULEMENT en mode actif.
   *
   * `null` couvre trois cas volontairement indistincts pour l'appelant, parce
   * qu'ils appellent la meme conduite — ne rien faire :
   *   - mode `shadow` : la promotion n'a pas eu lieu ;
   *   - `BOOTSTRAP` : pas de baseline, donc pas de score ;
   *   - sidecar injoignable : FAIL CLOSED. Une fenetre sans score n'est pas
   *     une fenetre normale. La rendre avec `alert: false` fermerait un
   *     episode ouvert sur la foi d'une panne de reseau.
   */
  private async handleWindow(
    machine: MachineRef,
    window: WindowStats,
    eventId?: string,
  ): Promise<MlWindowVerdict | null> {
    const version = this.modelVersion ?? 'unknown';
    const baseline = await this.baselines.forMachine(machine.id, version);

    const previousMean = await this.previousAcceptedMean(machine.id, window);
    const features =
      baseline === null
        ? null
        : buildFeatureVector(window, baseline, previousMean);

    // BOOTSTRAP : la fenetre est enregistree SANS score, ce qui est la seule
    // facon de constituer la periode d'amorcage dont la baseline a besoin.
    // Une fenetre non scorable n'est pas une fenetre perdue.
    if (features === null) {
      await this.persist(machine, window, null, baseline, 'BOOTSTRAP', eventId);
      return null;
    }

    // Le mode d'EXPLOITATION, estampille sur la ligne meme quand le sidecar
    // n'a pas repondu : la colonne dit sous quel regime la fenetre a ete
    // traitee, et `anomalyScore IS NULL` dit deja qu'aucun score n'est arrive.
    const operatingMode = this.mode === 'active' ? 'ACTIVE' : 'SHADOW';

    try {
      const scored = await this.scoreBounded(features);
      await this.persist(
        machine,
        window,
        {
          deviation: features.deviation,
          deltaLag1: features.delta_lag1,
          anomalyScore: scored.anomaly_score,
          threshold: scored.threshold,
          alert: scored.alert,
          modelVersion: scored.model_version,
        },
        baseline,
        operatingMode,
        eventId,
      );

      if (this.mode !== 'active') return null;

      return {
        alert: scored.alert,
        anomalyScore: scored.anomaly_score,
        threshold: scored.threshold,
        modelVersion: scored.model_version,
        windowStart: new Date(window.windowStart * 1000),
        windowEnd: new Date(window.windowEnd * 1000),
        windowSeconds: WINDOW_SECONDS,
        mean: window.mean,
        deviation: features.deviation,
      };
    } catch {
      // FAIL CLOSED. Pas de score par defaut, pas de derniere valeur connue,
      // et la fenetre n'est PAS mise en file : un score calcule cinq minutes
      // trop tard porte sur une chaine `delta_lag1` perimee et sur un instant
      // operationnel qui n'existe plus.
      //
      // Les STATISTIQUES sont malgre tout ecrites, colonnes de score nulles.
      // C'est ce qui permet de recuperer la periode ensuite, et c'est ce dont
      // le reentrainement a besoin. Le disjoncteur du client garde le journal
      // lisible ; rien n'est logue ici.
      await this.persist(
        machine,
        window,
        {
          deviation: features.deviation,
          deltaLag1: features.delta_lag1,
          anomalyScore: null,
          threshold: null,
          alert: null,
          modelVersion: null,
        },
        baseline,
        operatingMode,
        eventId,
      );
      return null;
    }
  }

  /**
   * `sidecar.score`, dans la limite de `maxInFlight` appels simultanes.
   * Au-dela, LEVE — et l'appelant prend son chemin FAIL CLOSED.
   */
  private async scoreBounded(
    features: Parameters<MlSidecarClient['score']>[0],
  ): ReturnType<MlSidecarClient['score']> {
    if (this.inFlight >= this.maxInFlight) {
      this.noteSaturation();
      throw new Error('sidecar sature');
    }
    this.inFlight++;
    try {
      return await this.sidecar.score(features);
    } finally {
      this.inFlight--;
    }
  }

  /** Un journal par minute au plus, avec le compte : lisible sous charge. */
  private noteSaturation() {
    this.saturatedSinceLog++;
    const now = Date.now();
    if (now - this.lastSaturationLog < 60_000) return;
    this.logger.warn(
      `sidecar sature (${this.maxInFlight} appels en cours) — ` +
        `${this.saturatedSinceLog} fenetre(s) enregistree(s) sans score depuis le dernier releve`,
    );
    this.saturatedSinceLog = 0;
    this.lastSaturationLog = now;
  }

  /**
   * La moyenne de la fenetre ACCEPTEE precedente, pour `delta_lag1`.
   *
   * Lue en base et non gardee en memoire : un redemarrage deplace l'ancre du
   * fenetrage, et une valeur en memoire ferait repartir la chaine a zero sans
   * que rien ne le signale. La requete est couverte par
   * `@@index([machineId, windowStart])`.
   */
  private async previousAcceptedMean(
    machineId: string,
    window: WindowStats,
  ): Promise<number | null> {
    const previous = await this.prisma.mlWindowScore.findFirst({
      where: {
        machineId,
        sensorType: 'CURRENT',
        windowStart: { lt: new Date(window.windowStart * 1000) },
      },
      orderBy: { windowStart: 'desc' },
      select: { mean: true },
    });
    return previous?.mean ?? null;
  }

  private async persist(
    machine: MachineRef,
    window: WindowStats,
    scored: {
      deviation: number;
      deltaLag1: number;
      anomalyScore: number | null;
      threshold: number | null;
      alert: boolean | null;
      modelVersion: string | null;
    } | null,
    baseline: { mean: number; std: number } | null,
    mode: 'BOOTSTRAP' | 'SHADOW' | 'ACTIVE',
    eventId?: string,
  ): Promise<void> {
    const modelVersion = scored?.modelVersion ?? this.modelVersion ?? 'unknown';

    await this.prisma.mlWindowScore.upsert({
      // Idempotence : un reessai apres expiration ne doit pas ecrire deux fois,
      // et un redemarrage peut re-deriver les fenetres de bordure.
      where: {
        machineId_sensorType_windowStart_modelVersion: {
          machineId: machine.id,
          sensorType: 'CURRENT',
          windowStart: new Date(window.windowStart * 1000),
          modelVersion,
        },
      },
      update: {},
      create: {
        machineId: machine.id,
        companyId: machine.companyId,
        sensorType: 'CURRENT',
        windowStart: new Date(window.windowStart * 1000),
        windowEnd: new Date(window.windowEnd * 1000),
        nPoints: window.nPoints,
        mean: window.mean,
        std: window.std,
        min: window.min,
        max: window.max,
        range: window.range,
        slope: window.slope,
        // En BOOTSTRAP il n'y a pas de reference : on ecrit 0 plutot que de
        // rendre la colonne nullable, et `mode` dit sans ambiguite que ces
        // deux valeurs ne veulent rien dire pour cette ligne.
        deviation: scored?.deviation ?? 0,
        deltaLag1: scored?.deltaLag1 ?? 0,
        anomalyScore: scored?.anomalyScore ?? null,
        threshold: scored?.threshold ?? null,
        alert: scored?.alert ?? null,
        modelVersion: scored?.modelVersion ?? null,
        baselineMean: baseline?.mean ?? 0,
        baselineStd: baseline?.std ?? 0,
        mode,
        eventId: eventId ?? null,
      },
    });
  }

  /** Etat du tampon — pour une sonde, jamais pour de la logique. */
  get counters() {
    return { ...this.buffer.counters, machines: this.buffer.trackedMachines };
  }
}
