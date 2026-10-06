import { Inject, Injectable, Logger, OnModuleInit, forwardRef } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { MachineStateCategory, MachineStatus } from '@prisma/client';

import { LIVENESS_MAX_THRESHOLD_MS, LivenessRegistry } from '../common/liveness-registry';
import { PlannedStopsService } from '../escalation/planned-stops.service';
import { PrismaService } from '../prisma/prisma.service';
import { InvalidationBus } from '../redis/invalidation-bus';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import {
  MachineStateRegistry,
  type Observation,
  type ResolvedState,
  type StateSource,
} from './machine-state-registry';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/** Qui a ouvert la période. Une période inexplicable est une période dont on ignore l'auteur. */
export type SpanOpener =
  | 'mqtt'
  | 'liveness'
  | 'sleep'
  | 'planned'
  | 'reset'
  | 'watchdog'
  | 'boot';

/**
 * Toutes les 15 s, et non chaque minute.
 *
 * L'ancienne cadence plaçait jusqu'à 60 s entre le silence et son constat — on
 * le lisait en base : toutes les périodes `TELEMETRY_LOSS` ouvertes par ce
 * balayage commençaient sur une seconde ronde de minute. Le coût qui justifiait
 * la minute était un `groupBy` sur `Event` ; il a disparu avec `lastEventAt`.
 */
const WATCHDOG_CRON = '*/15 * * * * *';

/**
 * Ce que l'enregistreur lit de la machine : sa societe, et rien d'autre.
 *
 * `learningMode` et `sleepMode` y figuraient aussi, mis en cache A VIE et
 * jamais relus nulle part : un piege pour le premier qui s'en serait servi —
 * ils auraient decrit la machine telle qu'a sa premiere trame. `companyId`,
 * lui, ne change pas par l'API (la mise a jour generique le retire).
 */
interface MachineContext {
  companyId: string;
}

/**
 * Persiste ce que le registre décide.
 *
 * Le registre dit QUAND l'état change ; ce service écrit les périodes, résout
 * le motif, et gère les deux moments où la vérité peut être perdue : le
 * redémarrage du serveur, et la machine qui se tait.
 *
 * Il utilise `PrismaService` brut, pas `TENANT_PRISMA` — c'est du code qui
 * tourne hors requête HTTP et couvre légitimement toutes les sociétés, comme
 * la passerelle MQTT et les crons de présence.
 */
@Injectable()
export class MachineStateRecorderService implements OnModuleInit {
  private readonly logger = new Logger(MachineStateRecorderService.name);

  /** `companyId` mis en cache : il ne change pas. Vide par `invalidate` a la suppression. */
  private readonly context = new Map<string, MachineContext>();

  /**
   * Ce processus ingere-t-il ? La reprise au demarrage et le chien de garde
   * pilotent le registre d'etats EN MEMOIRE, qui n'existe que la ou les trames
   * arrivent. Sur un autre replica, la reprise fermerait les periodes VIVANTES
   * que l'ingestion est en train d'ecrire.
   */
  private readonly ingests: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: MachineStateRegistry,
    private readonly plannedStops: PlannedStopsService,
    private readonly liveness: LivenessRegistry,
    // `forwardRef` : `MqttGatewayModule` importe déjà `MachineStateModule` pour
    // écrire les périodes, et ce service a besoin de la passerelle pour les
    // diffuser. Le cycle est réel et assumé — l'alternative serait de sortir la
    // passerelle dans un module à part, ce qui déplace huit autres appelants
    // pour un seul nouveau.
    @Inject(forwardRef(() => EventsGateway))
    private readonly wsGateway: EventsGateway,
    private readonly bus: InvalidationBus,
    config: ConfigService<AppConfig, true>,
  ) {
    this.ingests = config.get('ingestion', { infer: true }).enabled;
  }

  // ══ REPRISE AU DÉMARRAGE — le risque numéro un ═════════════════════════

  /**
   * Ferme les périodes restées ouvertes, **à la dernière observation, jamais
   * à `now()`**.
   *
   * Fermer à l'instant présent attribuerait la panne du SERVEUR au temps
   * d'arrêt de la MACHINE — en silence, et pour toujours. Un serveur redémarré
   * après un week-end ajouterait 48 h d'arrêt à une machine qui tournait.
   *
   * ON NE ROUVRE RIEN. La mesure qui interdit de faire autrement : MA-SK-02
   * affichait `status = RUNNING` alors que son dernier relevé datait de
   * 27 jours. Repartir de cette colonne, ce serait repartir d'une fiction. Le
   * trou entre la fermeture et la période suivante est du TEMPS NON OBSERVÉ,
   * et l'API de lecture le rapporte comme tel.
   */
  async onModuleInit(): Promise<void> {
    // Suppression faite par l'API, eventuellement sur un autre replica.
    //
    // Ici et PAS dans le constructeur : ce service a une dependance
    // `forwardRef`, et Nest execute alors le constructeur sur un objet
    // TEMPORAIRE dont il recopie ensuite les proprietes. Une fleche creee dans
    // le constructeur capturerait ce temporaire, pas l'instance servie.
    this.bus.on('machine-deleted', ({ machineId }) => this.invalidate(machineId as string));

    if (!this.ingests) return;
    const open = await this.prisma.machineStateSpan.findMany({
      where: { endedAt: null },
      select: { id: true, machineId: true, startedAt: true, category: true },
    });
    if (open.length === 0) return;

    // UNE seule requête pour toutes les machines. `Event` n'a aucun index —
    // pas même sur `machineId` — donc chaque lecture est un balayage
    // séquentiel. Un `groupBy` en fait un seul au lieu d'un par période.
    const lastSeen = await this.prisma.event.groupBy({
      by: ['machineId'],
      where: { machineId: { in: open.map((s) => s.machineId) } },
      _max: { createdAt: true },
    });
    const seenAt = new Map(lastSeen.map((r) => [r.machineId, r._max.createdAt]));

    const now = new Date();
    for (const span of open) {
      const observed = seenAt.get(span.machineId) ?? null;
      // Bornée des deux côtés : jamais avant le début, jamais après maintenant.
      const endedAt = new Date(
        Math.min(
          Math.max(observed?.getTime() ?? span.startedAt.getTime(), span.startedAt.getTime()),
          now.getTime(),
        ),
      );
      await this.close(span.id, endedAt, span.startedAt, true);
    }
    this.logger.log(
      `${open.length} période(s) rouverte(s) au démarrage, fermées à la dernière ` +
        `observation et marquées closedByRecovery — leur durée est une BORNE, pas une mesure`,
    );
  }

  // ══ LE POINT D'ENTRÉE ══════════════════════════════════════════════════

  /**
   * Enregistre une contribution. **Ne lève jamais.**
   *
   * Appelée depuis la passerelle MQTT sans `await` : une promesse rejetée
   * flottante fait tomber Node, et le chemin d'ingestion ne doit jamais
   * dépendre de celui-ci.
   */
  async record(
    machineId: string,
    source: StateSource,
    observation: Observation,
    openedBy: SpanOpener,
    dwellMs?: number,
  ): Promise<void> {
    try {
      const transition = this.registry.observe(
        machineId,
        source,
        observation,
        Date.now(),
        dwellMs ?? this.liveness.availabilityDwellFor(machineId),
      );
      if (transition.kind === 'unchanged') return;
      await this.persist(machineId, transition.closed, transition.opened, openedBy);
    } catch (error) {
      this.logger.error(
        `période d'état ignorée pour ${machineId} (${source}) : ${String(error)}`,
      );
    }
  }

  /**
   * Une trame capteur, avec tout ce qu'elle implique, en une seule résolution.
   *
   * Le statut, le calendrier et la panne sont posés ensemble : les poser l'un
   * après l'autre ouvrirait des périodes intermédiaires qui n'ont jamais eu
   * lieu.
   */
  async recordSensorFrame(
    machineId: string,
    status: MachineStatus,
    flags: { planned: boolean; faulted: boolean },
    openedBy: SpanOpener,
    dwellMs?: number,
  ): Promise<void> {
    try {
      const transition = this.registry.observeAll(
        machineId,
        [
          ['SENSOR', { status }],
          ['PLANNED', { active: flags.planned }],
          ['FAULT', { active: flags.faulted }],
        ],
        Date.now(),
        dwellMs ?? this.liveness.availabilityDwellFor(machineId),
      );
      if (transition.kind === 'unchanged') return;
      await this.persist(machineId, transition.closed, transition.opened, openedBy);
    } catch (error) {
      this.logger.error(
        `période d'état ignorée pour ${machineId} (trame capteur) : ${String(error)}`,
      );
    }
  }

  // ══ LE CHIEN DE GARDE ══════════════════════════════════════════════════

  /**
   * Deux rôles, et le second n'est couvert par rien d'autre.
   *
   * 1. Faire avancer le temps : un basculement en attente doit se confirmer
   *    même si la machine a cessé d'émettre — c'est précisément le cas d'une
   *    machine qui s'arrête net.
   *
   * 2. Déclarer muette une machine que `LivenessService` ne déclarera jamais.
   *    Celui-ci ne se déclenche que pour les boîtiers qu'il a VUS vivants, et
   *    son registre est en mémoire : après un redémarrage, une machine
   *    silencieuse depuis toujours n'est jamais signalée. C'est exactement
   *    pourquoi MA-SK-02 affichait RUNNING après 27 jours de silence.
   *
   * Le rôle 2 est désormais réellement couvert : le balayage part des MACHINES
   * et de leur `lastEventAt`, et non des périodes ouvertes — voir le commentaire
   * dans le corps.
   */
  @Cron(WATCHDOG_CRON)
  async sweep(): Promise<void> {
    if (!this.ingests) return;
    try {
      const now = Date.now();
      const mute = new Date(now - LIVENESS_MAX_THRESHOLD_MS);

      // ═══ POURQUOI ON PART DES MACHINES, ET NON DES PÉRIODES OUVERTES ═══
      //
      // La version précédente ne considérait que les machines ayant DÉJÀ une
      // période ouverte. Or `onModuleInit` les ferme TOUTES et n'en rouvre
      // aucune : après un redémarrage l'ensemble est vide, le balayage sortait
      // sur son `return` anticipé, et la machine silencieuse n'était jamais
      // déclarée muette. Le rôle 2 ci-dessus — le seul cas que rien d'autre ne
      // couvre — ne s'exécutait donc jamais dans le seul cas qui le motive.
      //
      // `lastEventAt` est tenu par la trame elle-même (passerelle MQTT), ce qui
      // rend ce balayage indépendant de `Event` : une seule lecture indexée,
      // et non un `groupBy` sur une table de plusieurs centaines de milliers de
      // lignes.
      const candidates = await this.prisma.machine.findMany({
        where: {
          sleepMode: false,
          // La condition d'arrêt est « PAS DÉJÀ muette », et surtout pas
          // « a une période ouverte » : après un redémarrage il n'y en a
          // aucune, et exiger l'ouverture ramènerait exactement l'angle mort
          // que ce balayage existe pour couvrir.
          NOT: { stateSpans: { some: { endedAt: null, category: 'TELEMETRY_LOSS' } } },
          OR: [
            { lastEventAt: { lt: mute } },
            // Jamais rien reçu, et pourtant la colonne prétend autre chose
            // qu'« éteinte » : c'est le cas MA-SK-02. Une machine jamais mise
            // en service, elle, est `OFF` et ne contredit rien — on ne lui
            // fabrique pas de période.
            { lastEventAt: null, status: { not: 'OFF' } },
          ],
        },
        select: { id: true },
      });

      for (const { id } of candidates) {
        await this.record(id, 'LIVENESS', { active: true }, 'watchdog');
      }

      // Rôle 1 — faire avancer le temps pour les machines encore suivies, afin
      // qu'un basculement en attente se confirme même sans nouvelle trame.
      const pending = await this.prisma.machineStateSpan.findMany({
        where: { endedAt: null, category: { in: ['RUNNING', 'IDLE', 'ERROR'] } },
        select: { machineId: true },
      });
      for (const { machineId } of pending) {
        const transition = this.registry.tick(
          machineId,
          now,
          this.liveness.availabilityDwellFor(machineId),
        );
        if (transition.kind === 'changed') {
          await this.persist(machineId, transition.closed, transition.opened, 'watchdog');
        }
      }
    } catch (error) {
      this.logger.error(`balayage des périodes d'état ignoré : ${String(error)}`);
    }
  }

  // ══ ÉCRITURE ═══════════════════════════════════════════════════════════

  private async persist(
    machineId: string,
    closed: ResolvedState | null,
    opened: ResolvedState,
    openedBy: SpanOpener,
  ): Promise<void> {
    if (closed !== null) {
      const previous = await this.prisma.machineStateSpan.findFirst({
        where: { machineId, endedAt: null },
        select: { id: true, startedAt: true },
      });
      if (previous !== null) {
        await this.close(previous.id, new Date(opened.startedAt), previous.startedAt, false);
      }
    }
    await this.open(machineId, opened, openedBy);
    await this.announce(machineId, closed, opened);
  }

  /**
   * Pousse le changement de régime aux écrans connectés.
   *
   * C'était le chaînon manquant : la couche qui SAIT — la seule qui connaisse
   * `TELEMETRY_LOSS` et `SLEEP` — n'émettait rien, et le tableau de bord ne
   * lisait que `Machine.status`, qui ne connaît ni l'un ni l'autre. Une machine
   * dont le boîtier meurt restait affichée `RUNNING` jusqu'au rechargement.
   *
   * NE LÈVE JAMAIS : les cinq appelants invoquent l'enregistrement en `void`.
   * Une diffusion ratée ne doit pas faire perdre la période, qui est écrite,
   * elle. L'écran se resynchronisera à la prochaine lecture HTTP.
   */
  private async announce(
    machineId: string,
    closed: ResolvedState | null,
    opened: ResolvedState,
  ): Promise<void> {
    try {
      const context = await this.contextFor(machineId);
      if (context === null) return;
      const span = await this.prisma.machineStateSpan.findFirst({
        where: { machineId, endedAt: null },
        select: { reasonSource: true, reasonCode: true },
      });
      this.wsGateway.emitMachineState(context.companyId, {
        machineId,
        category: opened.category,
        rawStatus: opened.rawStatus,
        startedAt: new Date(opened.startedAt).toISOString(),
        previousCategory: closed?.category ?? null,
        reasonSource: span?.reasonSource ?? null,
        reasonCode: span?.reasonCode ?? null,
      });
    } catch (error) {
      this.logger.warn(`diffusion d'état ignorée pour ${machineId} : ${String(error)}`);
    }
  }

  private async close(
    id: string,
    endedAt: Date,
    startedAt: Date,
    byRecovery: boolean,
  ): Promise<void> {
    // `updateMany … endedAt: null` : une seconde fermeture est un no-op qui
    // rend `count: 0`, pas une erreur. La contrainte CHECK en base refuse une
    // durée négative, donc on borne ici plutôt que de la laisser échouer.
    const seconds = Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));
    await this.prisma.machineStateSpan.updateMany({
      where: { id, endedAt: null },
      data: { endedAt, durationSec: seconds, closedByRecovery: byRecovery },
    });
  }

  private async open(
    machineId: string,
    state: ResolvedState,
    openedBy: SpanOpener,
  ): Promise<void> {
    const context = await this.contextFor(machineId);
    if (context === null) return;

    const startedAt = new Date(state.startedAt);
    const reason = await this.resolveReason(machineId, state.category, context, startedAt);

    try {
      await this.prisma.machineStateSpan.create({
        data: {
          machineId,
          companyId: context.companyId,
          category: state.category,
          rawStatus: state.rawStatus,
          startedAt,
          openedBy,
          ...reason,
        },
      });
    } catch (error: any) {
      // P2002 sur l'index partiel « une seule période ouverte par machine ».
      // Deux chemins ont couru en parallèle ; la période existe déjà, et c'est
      // le résultat voulu. Même récupération que `ValidationRequestsService`.
      if (error?.code !== 'P2002') throw error;
    }
  }

  /**
   * Le motif, résolu À L'OUVERTURE et **jamais re-résolu**.
   *
   * Un arrêt planifié déclaré après coup n'est pas crédité rétroactivement.
   * L'alternative — des motifs mutables — ferait que le rapport d'hier et la
   * relecture d'aujourd'hui diffèrent sur la même journée, ce qui est
   * inacceptable pour une mesure. Une réattribution rétroactive doit être un
   * traitement séparé, explicite et tracé.
   *
   * La question au technicien n'est PAS posée ici : demander à l'ouverture,
   * c'est demander sur un arrêt de deux secondes.
   */
  private async resolveReason(
    machineId: string,
    category: MachineStateCategory,
    context: MachineContext,
    at: Date,
  ): Promise<Record<string, unknown>> {
    if (category === 'RUNNING') return {};

    if (category === 'PLANNED_STOP') {
      const stop = await this.plannedStops.findActivePlannedStop(machineId, at);
      if (stop !== null) {
        return {
          reasonSource: 'PLANNED_STOP',
          reasonCode: stop.type,
          reasonText: stop.description ?? null,
          reasonAt: at,
          plannedStopId: stop.id,
        };
      }
    }

    if (category === 'SLEEP') {
      const machine = await this.prisma.machine.findUnique({
        where: { id: machineId },
        select: { sleepReason: true },
      });
      return {
        reasonSource: 'SLEEP',
        reasonCode: 'SLEEP',
        reasonText: machine?.sleepReason ?? null,
        reasonAt: at,
      };
    }

    // ERROR : l'ordre de réparation et la question `FAULT_REAL` existent déjà
    // pour cette période. Poser une seconde question produirait deux étiquettes
    // de qualités différentes sur un seul fait.
    if (category === 'ERROR') {
      return { reasonSource: 'INHERITED', reasonCode: 'FAULT', reasonAt: at };
    }

    // IDLE et TELEMETRY_LOSS repartent sans motif. IDLE sera proposé au
    // technicien par le cron ; TELEMETRY_LOSS n'a pas à l'être — poser la
    // question « pourquoi la machine s'est-elle arrêtée ? » quand le boîtier
    // s'est tu, c'est la mauvaise question à la mauvaise personne.
    return {};
  }

  private async contextFor(machineId: string): Promise<MachineContext | null> {
    const cached = this.context.get(machineId);
    if (cached !== undefined) return cached;

    const machine = await this.prisma.machine.findUnique({
      where: { id: machineId },
      select: { companyId: true },
    });
    if (machine === null) return null;

    const context: MachineContext = { companyId: machine.companyId };
    this.context.set(machineId, context);
    return context;
  }

  /**
   * À appeler quand une machine change de société ou est supprimée —
   * `MachinesService.delete` le diffuse (`machine-deleted`). Sans cela, sa société et sa série
   * restaient en mémoire pour la vie du processus.
   */
  invalidate(machineId: string): void {
    this.context.delete(machineId);
    this.registry.forget(machineId);
  }
}
