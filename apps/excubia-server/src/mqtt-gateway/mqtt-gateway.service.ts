import { Injectable, Logger, NotFoundException, OnModuleInit, OnModuleDestroy, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as mqtt from 'mqtt';
import { PrismaService } from '../prisma/prisma.service';
import { EscalationService } from '../escalation/escalation.service';
import { EscalationLadderService } from '../escalation/escalation-ladder.service';
import { EventsGateway } from './events.gateway';
import { JetsonRegistryService } from '../jetsons/jetson-registry.service';
import { SensorSnapshotBuilder } from './sensor-snapshot-builder';
import { KnowledgeBaseHintProvider } from './knowledge-base-hint-provider';
import { FaultEpisodeRegistry } from './fault-episode-registry';
import { LivenessRegistry } from '../common/liveness-registry';
import { classifyCurrent, classifyVibration, isStuckCurrent } from './sensor-thresholds';
import { CurrentWindowBuffer } from '../ml/current-window-buffer';
import { JetsonHeartbeatService } from './jetson-heartbeat.service';
import { MACHINE_REALTIME_VIEW, withJetsonPresence } from '../machines/machine-view';
import type { AppConfig } from '../config/configuration';
import type { AuthUser } from '../auth/auth-user';
import { ValidationRequestsService } from '../validation/validation-requests.service';
import { MlScoringService } from '../ml/ml-scoring.service';
import type { MlWindowVerdict } from '../ml/ml-scoring.service';
import { decideMlAlert } from './ml-alert-policy';
import { machineStatusFor } from './machine-status-map';
import { MachineStateRecorderService } from '../machine-state/machine-state-recorder.service';
import { IngestTargetCache, type IngestTarget } from '../cache/ingest-target-cache.service';
import { MachineUpdateBroadcaster } from './machine-update-broadcaster';
import { QueueService } from '../queue/queue.service';
import { InvalidationBus } from '../redis/invalidation-bus';
import { Prisma } from '@prisma/client';

/** File BullMQ des effets d'une panne qui s'ouvre. */
export const FAULT_OPENED_QUEUE = 'fault-opened';

interface FaultOpenedJob {
  machineId: string;
  eventId: string;
  metric: string;
  band: string;
  priority: string;
  description: string;
  errorCode: string | null;
}

@Injectable()
export class MqttGatewayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttGatewayService.name);
  /**
   * Fenetres de 60 s pour la regle « capteur bloque ». Un tampon A PART de
   * celui de `MlScoringService` : la regle physique doit tourner meme quand
   * `ML_SCORING_ENABLED` est faux.
   */
  private readonly stuckWindows = new CurrentWindowBuffer();
  private client: mqtt.MqttClient;

  constructor(
    private prisma: PrismaService,
    private escalation: EscalationService,
    private ladder: EscalationLadderService,
    private wsGateway: EventsGateway,
    private jetsons: JetsonRegistryService,
    private readonly configService: ConfigService<AppConfig, true>,
    private snapshot: SensorSnapshotBuilder,
    private episodes: FaultEpisodeRegistry,
    private liveness: LivenessRegistry,
    private kbHints: KnowledgeBaseHintProvider,
    private jetsonHeartbeat: JetsonHeartbeatService,
    @Inject(forwardRef(() => ValidationRequestsService))
    private validation: ValidationRequestsService,
    private mlScoring: MlScoringService,
    private stateRecorder: MachineStateRecorderService,
    private targets: IngestTargetCache,
    private machineUpdates: MachineUpdateBroadcaster,
    private queue: QueueService,
    private bus: InvalidationBus,
  ) {}

  async onModuleInit() {
    // Machine supprimee : ses episodes ne doivent pas rester en memoire. Dans
    // `onModuleInit` et non le constructeur — dependance `forwardRef`, voir
    // MachineStateRecorderService.onModuleInit.
    this.bus.on('machine-deleted', ({ machineId }) => this.episodes.forget(machineId as string));

    // AVANT la connexion au broker : la premiere trame peut ouvrir une panne.
    this.queue.register<FaultOpenedJob>(
      FAULT_OPENED_QUEUE,
      (job) => this.processFaultOpened(job),
      { concurrency: 4 },
    );

    // Un seul processus ingere (INGESTION_ENABLED) : deux abonnes a
    // `excubia/#` traiteraient chaque trame deux fois — deux evenements, et
    // deux ordres pour chaque panne. Les autres replicas servent l'API et
    // executent les travaux en file, dont `fault-opened`, enregistre ci-dessus.
    if (!this.configService.get('ingestion', { infer: true }).enabled) {
      this.logger.log('INGESTION_ENABLED=false — pas d\'abonnement MQTT sur ce processus');
      return;
    }

    const brokerUrl = this.configService.get('mqtt.brokerUrl', { infer: true });
    this.client = mqtt.connect(brokerUrl);

    this.client.on('connect', () => {
      this.logger.log(`Connected to broker ${brokerUrl}`);
      this.client.subscribe('excubia/#', (err) => {
        if (!err) this.logger.log('Subscribed to excubia/#');
      });
    });

    this.client.on('message', async (topic, message) => {
      try {
        const data = JSON.parse(message.toString());
        this.logger.debug(`${topic} → ${JSON.stringify(data)}`);
        await this.handleMessage(topic, data);
      } catch (e) {
        this.logger.error(`Parse error on ${topic}: ${(e as Error).message}`);
      }
    });

    this.client.on('error', (err) => {
      this.logger.error(`Broker error: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    if (this.client) this.client.end();
  }

  // ============================================
  // ROUTEUR DE MESSAGES
  // ============================================

  private async handleMessage(topic: string, data: any) {
    const parts = topic.split('/');
    if (parts.length < 4 || parts[0] !== 'excubia') return;

    // ============================================
    // HEARTBEAT : excubia/jetsons/{machineId}/heartbeat
    // ============================================
    if (parts[1] === 'jetsons' && parts[3] === 'heartbeat') {
      await this.jetsonHeartbeat.handleHeartbeat(parts[2], data);
      return;
    }

    // Format topic: excubia/machines/{machineId}/{sensorType}
    if (parts[1] !== 'machines') return;
    const machineIdentifier = parts[2];
    const messageType = parts[3];

    const { machine, jetsonId } = await this.resolveTarget(machineIdentifier);
    // Signe de vie : une lecture capteur prouve que le boîtier est vivant,
    // même si son heartbeat suivant n'est pas encore dû. On le nourrit AVANT
    // tout traitement — même une trame qu'on écarte ensuite atteste la vie.
    if (jetsonId) this.liveness.touch(jetsonId, machine?.id ?? null);
    if (!machine) {
      // Boitier reconnu mais sans machine affectee : etat normal d'un Jetson
      // en stock ou en cours de reaffectation, pas une anomalie.
      if (jetsonId) {
        this.logger.debug(`Boitier ${machineIdentifier} non lie — trame ignoree`);
      } else {
        this.logger.warn(`Emetteur inconnu: ${machineIdentifier}`);
      }
      return;
    }

    switch (messageType) {
      case 'current':
        await this.handleCurrentEvent(machine, data);
        break;
      case 'vibration':
        await this.handleVibrationEvent(machine, data);
        break;
      case 'tower':
        await this.handleTowerEvent(machine, data);
        break;
      case 'vision':
        await this.handleVisionEvent(machine, data);
        break;
      case 'fusion':
        await this.handleFusionEvent(machine, data);
        break;
      default:
        // Capteur custom — enregistre quand même
        await this.createEvent(machine.id, messageType.toUpperCase(), data);
    }
  }

  // ============================================
  // TROUVER LA MACHINE
  // ============================================

  /**
   * Resout la machine destinataire d'une trame de capteur.
   *
   * Le topic porte l'identite du BOITIER (son matricule), plus celle de la
   * machine : depuis le lot flotte, un boitier est deplacable, c'est donc lui
   * qui parle et le serveur qui dit quelle machine il surveille.
   *
   * CONTINUITE — cette bascule ne casse aucun appareil en service : le
   * matricule des boitiers migres vaut l'ancien `Machine.id`, precisement la
   * valeur qu'ils publient deja (`cfg["machine_id"]` cote edge). Aucun reflash
   * n'est requis pour que la resolution fonctionne.
   *
   * Le repli par NOM est conserve : la vision publie encore sous
   * `excubia/machines/{machine_name}/vision` (app.py). Le retirer couperait
   * ce flux. Il disparaitra avec la bascule MQTT stricte, hors de ce lot.
   */
  private resolveTarget(identifier: string): Promise<IngestTarget> {
    // En cache : cette resolution tourne a CHAQUE trame. Voir IngestTargetCache
    // pour la regle d'invalidation.
    return this.targets.resolve(identifier, () => this.loadTarget(identifier));
  }

  private async loadTarget(identifier: string): Promise<IngestTarget> {
    const jetson = await this.jetsons.findByMatricule(identifier);
    if (jetson) {
      // Boitier connu mais NON LIE : il est vivant et le dira via son
      // heartbeat, mais ses mesures ne concernent aucune machine. On ne
      // fabrique donc aucun evenement — ce serait inventer de la telemetrie.
      return { machine: jetson.machine, jetsonId: jetson.id };
    }

    // `learningMode` et `sleepMode` sont SELECTIONNES, et ce n'est pas
    // cosmetique : `onEpisodeTransition` et `createAutoTicket` les lisent pour
    // taire une machine en rodage ou en sommeil. Absents du select, ils
    // valaient `undefined`, la condition etait toujours fausse, et la garde ne
    // s'est jamais declenchee — des machines declarees en SHADOW emettaient
    // ordres et questions comme les autres.
    const byName = await this.prisma.machine.findFirst({
      where: { name: { contains: identifier, mode: 'insensitive' } },
      select: { id: true, companyId: true, name: true, learningMode: true, sleepMode: true },
    });
    return { machine: byName, jetsonId: null };
  }


  // ============================================
  // HANDLERS PAR TYPE DE CAPTEUR
  // ============================================

  private async handleCurrentEvent(machine: any, data: any) {
    const state = this.classifyCurrentState(data.rms || data.value || 0);
    const event = await this.createEvent(machine.id, 'CURRENT', data, state);

    // Un ordre par EPISODE : on signale CHAQUE lecture, en panne ou non, et
    // seul le front montant en ouvre un. Le retour à la normale ferme
    // l'épisode — c'est lui qui rend la panne suivante détectable.
    //
    // POSÉ AVANT `updateMachineStatus`, et c'est le sens de l'ordre : celui-ci
    // lit `anyFaulted` pour décider de la catégorie. En le posant après, la
    // trame écrivait la période avec le drapeau de la trame PRÉCÉDENTE, et la
    // période `ERROR` accusait une trame de retard sur `Machine.status`
    // — mesuré à +2,05 s contre +4,11 s en sortie.
    const currentTransition = this.episodes.observe(machine.id, 'CURRENT', state === 'OVERCURRENT');

    // Mise à jour statut machine
    await this.updateMachineStatus(machine.id, state);

    await this.onEpisode(machine, 'CURRENT', currentTransition, state, event, {
      priority: 'CRITICAL',
      description: `Surconsommation detectee: ${data.rms}A`,
    });

    // ---- CAPTEUR BLOQUE (EXCUBIA-25) ----------------------------------------
    // Regle physique sur fenetres de 60 s, cle d'episode propre : partager
    // `CURRENT` ferait que la trame suivante (3,5 A, RUNNING) clorait
    // l'episode. Evenement DEDIE a l'ouverture, comme `openMlEpisode` :
    // `RepairOrder.eventId` est unique et la trame peut deja porter un ordre.
    for (const window of this.stuckWindows.push(machine.id, {
      ts: Number(data.timestamp),
      value: Number(data.rms ?? data.value),
    })) {
      const transition = this.episodes.observe(machine.id, 'CURRENT_STUCK', isStuckCurrent(window));
      const stuckEvent =
        transition === 'opened'
          ? await this.createEvent(machine.id, 'CURRENT_STUCK', { ...window }, 'STUCK')
          : event;
      await this.onEpisode(machine, 'CURRENT_STUCK', transition, 'STUCK', stuckEvent, {
        priority: 'HIGH',
        description:
          `Capteur de courant bloque : ${window.mean.toFixed(2)} A, ecart-type ` +
          `${window.std.toFixed(3)} sur 60 s. La mesure ne varie plus — verifier le capteur.`,
        errorCode: 'SENSOR_STUCK_CURRENT',
      });
    }

    // ---- SCORING ML, HORS DU CHEMIN CRITIQUE -------------------------------
    //
    // `void` et non `await`, deliberement. `handleMessage` est attendu par le
    // handler MQTT ; y placer un aller-retour reseau de 2 s serialiserait
    // l'ingestion derriere le sidecar, et a 2 s de cadence par machine cela
    // fabriquerait un retard qui ne se resorbe jamais.
    //
    // `observeCurrent` enveloppe tout son corps dans un try/catch : une
    // promesse rejetee flottante fait tomber Node sous `unhandledRejection`.
    //
    // Placee EN DERNIER pour qu'elle ne puisse ni retarder, ni reordonner, ni
    // lever dans `createEvent`, `updateMachineStatus`, `episodes.observe` ou
    // `createAutoTicket`. Le detecteur a seuils reste le chemin produit ; ceci
    // s'ajoute et n'enleve rien.
    //
    // Le `.then` ne change RIEN a cette propriete : il n'y a toujours pas de
    // `await` ici, donc l'ingestion n'attend ni le sidecar ni l'ouverture d'un
    // ordre. En mode `shadow`, `observeCurrent` rend un tableau vide et la
    // suite ne fait rien du tout.
    void this.mlScoring
      .observeCurrent(machine, data, event?.id)
      .then((verdicts) => this.onMlVerdicts(machine, verdicts))
      .catch((err) =>
        this.logger.error(`chemin ML ignore : ${(err as Error).message}`),
      );
  }

  private async handleVibrationEvent(machine: any, data: any) {
    const anomalyScore = data.anomaly_score || 0;
    const state = classifyVibration(anomalyScore);
    const event = await this.createEvent(machine.id, 'VIBRATION', data, state);

    const vibrationTransition = this.episodes.observe(machine.id, 'VIBRATION', state === 'ANOMALY');
    await this.onEpisode(machine, 'VIBRATION', vibrationTransition, state, event, {
      priority: 'HIGH',
      description: `Vibration anormale detectee: score ${anomalyScore}`,
    });
  }

  private async handleTowerEvent(machine: any, data: any) {
    let state = 'UNKNOWN';
    if (data.red) state = 'RED';
    else if (data.orange) state = 'ORANGE';
    else if (data.green) state = 'GREEN';
    else state = 'OFF';

    const event = await this.createEvent(machine.id, 'TOWER', data, state);

    // Mise à jour statut machine. updateMachineStatus mappe déjà
    // RED→ERROR · ORANGE→IDLE · GREEN→RUNNING via son statusMap ; on lui passe
    // l'état brut. (Avant on passait 'IDLE', absent du statusMap → orange
    // retombait à tort en OFF.)
    const errorCode = data.errorCode || data.error_code;
    const message = data.message || 'Tour lumineuse rouge - machine en erreur';
    // Posé AVANT `updateMachineStatus` : celui-ci lit `anyFaulted`.
    const transition = this.episodes.observe(machine.id, 'TOWER', state === 'RED');

    await this.updateMachineStatus(machine.id, state);
    await this.onEpisode(machine, 'TOWER', transition, state, event, {
      priority: 'HIGH',
      description: message,
      errorCode,
    });

    if (transition === 'ongoing' && errorCode) {
      // Si l'ordre de cet episode est encore en file (quelques ms, ou un
      // reessai), il n'est pas trouve ici : rien n'est perdu, le code arrive
      // deja avec le travail d'ouverture, et la trame suivante enrichira.
      // Épisode déjà ouvert : la tour apporte son code erreur, on enrichit
      // l'ordre de CET épisode plutôt que d'en créer un second.
      const current = await this.prisma.repairOrder.findFirst({
        where: { machineId: machine.id, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (current && !current.errorCode) {
        await this.prisma.repairOrder.update({
          where: { id: current.id },
          data: { errorCode, description: `${message} | ${current.description || ''}` },
        });
        this.logger.log(`Ticket ${current.id.substring(0, 8)} enrichi du code #${errorCode}`);
      }
    }
  }

  private async handleVisionEvent(machine: any, data: any) {
    const state = data.error_code ? 'ERROR' : data.state || 'NORMAL';
    const event = await this.createEvent(machine.id, 'VISION', data, state, data.priority);

    const faulted = state === 'ERROR' || Boolean(data.error_code);
    // La vision pilote aussi l'etat machine (table: vision -> machine ERROR).
    // Event-only: elle n'emet qu'en panne, donc cet ERROR ne se leve qu'au
    // retour normal d'un AUTRE capteur ou au reset manuel — jamais par minuterie.
    // Posé AVANT `updateMachineStatus` : celui-ci lit `anyFaulted`.
    const visionTransition = this.episodes.observe(machine.id, 'VISION', faulted);

    await this.updateMachineStatus(machine.id, faulted ? 'ERROR' : 'RUNNING');
    await this.onEpisode(machine, 'VISION', visionTransition, state, event, {
      priority: data.priority >= 70 ? 'CRITICAL' : 'HIGH',
      description: `${data.error_text || 'Erreur detectee par vision'}`,
      errorCode: data.error_code,
    });
  }

  private async handleFusionEvent(machine: any, data: any) {
    // Événement de fusion des 4 capteurs (décision combinée du Jetson).
    //
    // `FUSION` et non `VISION` : la cle du registre d'episodes dit `FUSION`, le
    // `metric` de la demande de validation dit `FUSION`, et ce troisieme point
    // disait `VISION`. La demande partait donc avec une valeur ABSENTE de
    // l'enum `SensorType` — insert refuse par Prisma, erreur avalee par le
    // try/catch de `onEpisodeTransition`, et ZERO etiquette pour toute panne
    // detectee par fusion, sans que rien ne le signale.
    //
    // Les replier sur `VISION` aurait fait pire : les deux flux auraient
    // partage la cle `machineId:VISION` et se seraient masques l'un l'autre
    // dans le registre.
    const event = await this.createEvent(machine.id, 'FUSION', data, data.state, data.priority);

    const fusionFaulted = data.state === 'ERROR' && data.priority >= 40;
    // Posé AVANT `updateMachineStatus` : celui-ci lit `anyFaulted`.
    const fusionTransition = this.episodes.observe(machine.id, 'FUSION', fusionFaulted);

    await this.updateMachineStatus(machine.id, data.state === 'ERROR' ? 'ERROR' : data.state === 'RUNNING' ? 'RUNNING' : 'IDLE');
    await this.onEpisode(machine, 'FUSION', fusionTransition, data.state, event, {
      priority: data.priority >= 70 ? 'CRITICAL' : data.priority >= 40 ? 'HIGH' : 'MEDIUM',
      description: data.description || 'Anomalie detectee par fusion capteurs',
      errorCode: data.error_code,
    });
  }

  // ============================================
  // UTILITAIRES
  // ============================================

  private classifyCurrentState(rms: number): string {
    // Bandes centralisees + documentees (voir sensor-thresholds.ts), a garder
    // synchronisees avec le simulateur.
    return classifyCurrent(rms);
  }

    private async createEvent(
    machineId: string,
    sensorType: string,
    data: any,
    state?: string,
    priority?: number,
  ) {
    const event = await this.prisma.event.create({
      data: {
        machineId,
        sensorType: sensorType as any,
        data,
        state: state || 'UNKNOWN',
        priority: priority || 0,
      },
      include: { machine: true },
    });


    // Émettre en temps réel via WebSocket
    this.wsGateway.emitNewEvent(event.machine.companyId, event);

    return event;
  }

  private async updateMachineStatus(machineId: string, state: string) {
    const { status, known } = machineStatusFor(state);
    if (!known) {
      this.logger.warn(
        `[STATUT NON MAPPE] machine=${machineId} etat="${state}" — replie sur OFF. ` +
          `Ajouter cette bande a STATUS_MAP si elle est legitime.`,
      );
    }

    // Vérifier si c'est un arrêt planifié
    let isPlanned = false;
    if (status === 'OFF' || status === 'IDLE') {
      isPlanned = await this.escalation.isPlannedStop(machineId);
    }

    // ---- HISTOIRE DES ÉTATS, HORS DU CHEMIN CRITIQUE ----------------------
    //
    // Posée ICI et non dans les quatre appelants : les quatre y convergent, et
    // dupliquer l'appel ferait diverger un jour l'un des quatre. Posée AVANT le
    // `return` de la branche « arrêt planifié », sinon celle-ci — le seul cas
    // où la machine est explicitement à l'arrêt — ne serait jamais enregistrée.
    //
    // `void` : jamais attendu, ne rejette jamais. `handleMessage` est attendu
    // par le handler MQTT ; y ajouter des écritures serialiserait l'ingestion.
    //
    // PLUS DE DÉCALAGE D'UNE TRAME. `episodes.observe` est désormais appelé
    // AVANT `updateMachineStatus` dans les quatre handlers, donc `anyFaulted`
    // reflète la trame COURANTE et la frontière ERROR est posée à la trame près.
    // Mesuré avant/après sur le parc de démonstration : entrée +2,05 s → +0,04 s,
    // sortie +4,11 s → une seule frontière antidatée.
    //
    // La cadence observée du boîtier fixe le délai de confirmation RUNNING↔IDLE :
    // trente secondes valent une trame à 30 s et quinze à 2 s. Voir
    // `LivenessRegistry.availabilityDwellFor`.
    void this.stateRecorder.recordSensorFrame(
      machineId,
      status,
      { planned: isPlanned, faulted: this.episodes.anyFaulted(machineId) },
      'mqtt',
      this.liveness.availabilityDwellFor(machineId),
    );

    // `lastEventAt` accompagne CHAQUE écriture de `status`, dans la même
    // requête : zéro aller-retour supplémentaire. C'est ce qui rend la colonne
    // `status` datable — sans elle, une valeur périmée est indiscernable d'une
    // valeur fraîche, et c'est ainsi que MA-SK-02 a pu afficher RUNNING après
    // 27 jours de silence. Le chien de garde part de là.
    const seenAt = new Date();

    if (isPlanned) {
      await this.prisma.machine.update({
        where: { id: machineId },
        data: { status: 'PLANNED_STOP', lastEventAt: seenAt },
      });
      return;
    }

    // UNE requete : ecrit le statut ET rend celui qu'il remplace.
    //
    // Avant : un `update` puis une relecture de la machine avec quatre
    // relations, puis un push `machine:update` — a CHAQUE trame, soit toutes
    // les 2 s par capteur, pour un statut qui ne change presque jamais.
    //
    // L'ancien statut vient de la BASE, pas d'une memoire locale : d'autres
    // ecrivent cette colonne (vivacite -> OFF, reset -> IDLE). Comparer a
    // « ce que j'ai diffuse la derniere fois » manquerait leur ecriture, et
    // l'ecran resterait sur OFF alors que la machine a repris.
    //
    // `FOR UPDATE` dans la sous-requete : deux trames de la meme machine
    // traitees en parallele (l'ingestion ne les serialise pas) ne lisent pas
    // toutes deux le meme ancien statut.
    const [row] = await this.prisma.$queryRaw<Array<{ previous: string }>>`
      UPDATE "Machine" AS m
      SET "status" = ${status}::"MachineStatus", "lastEventAt" = ${seenAt}
      FROM (SELECT "status" FROM "Machine" WHERE "id" = ${machineId} FOR UPDATE) AS old
      WHERE m."id" = ${machineId}
      RETURNING old."status"::text AS previous
    `;
    // Statut inchange : rien a diffuser. La trame elle-meme part deja en
    // `event:new`, et aucun ecran ne lit `lastEventAt` depuis ce push.
    if (!row || row.previous === status) return;

    // Changement : la machine ENTIERE, meme projection que la lecture HTTP.
    await this.machineUpdates.broadcast(machineId);
  }

  /**
   * Transition d'episode d'un capteur : OUVERTURE en file, le reste en ligne.
   *
   * La DECISION (`episodes.observe`) a deja ete prise, en ligne, par
   * l'appelant : le registre d'episodes est en memoire et ne doit pas changer
   * de processus. Seuls les EFFETS de l'ouverture partent en file.
   *
   * `cleared` (fermeture de la fenetre de validation) reste en ligne : une
   * mise a jour, sans destinataire ni ordre.
   */
  private async onEpisode(
    machine: any,
    metric: string,
    transition: string,
    band: string,
    event: { id: string },
    ticket: { priority: string; description: string; errorCode?: string | null },
  ) {
    if (transition === 'opened') {
      await this.faultOpened(machine, event, metric, band, ticket);
    } else {
      await this.onEpisodeTransition(machine, metric, transition, band, event);
    }
  }

  /**
   * Programme les effets d'une panne qui s'ouvre : demande de validation,
   * ordre de reparation, niveau 1 d'escalade.
   *
   * ═══ POURQUOI UNE FILE ═══
   *
   * Une erreur passagere (base, reseau) pendant ces ~15 requetes PERDAIT
   * l'ordre : l'episode etait ouvert en memoire, la trame suivante disait
   * `ongoing`, et plus rien ne le recreait. En file, le travail reessaie
   * (5 fois, 2 s puis le double). Sans QUEUE_REDIS_URL : en ligne, attendu,
   * comme avant.
   *
   * L'EVENEMENT fait l'identifiant : une panne = un travail, meme demande deux
   * fois. Et chaque etape est rejouable — `validation.open` reutilise la
   * demande ouverte, et `RepairOrder.eventId` est unique.
   */
  private async faultOpened(
    machine: { id: string },
    event: { id: string },
    metric: string,
    band: string,
    ticket: { priority: string; description: string; errorCode?: string | null },
  ) {
    await this.queue.add<FaultOpenedJob>(
      FAULT_OPENED_QUEUE,
      {
        machineId: machine.id,
        eventId: event.id,
        metric,
        band,
        priority: ticket.priority,
        description: ticket.description,
        errorCode: ticket.errorCode ?? null,
      },
      { jobId: `fault__${event.id}`, attempts: 5, backoffMs: 2_000 },
    );
  }

  /** Execute un travail `fault-opened`, en file ou en ligne. */
  private async processFaultOpened(job: FaultOpenedJob) {
    // La machine est RELUE : le travail peut s'executer apres un reessai, et
    // rodage ou sommeil ont pu changer depuis la trame. C'est l'etat au moment
    // d'ouvrir l'ordre qui compte.
    const machine = await this.prisma.machine.findUnique({
      where: { id: job.machineId },
      select: {
        id: true,
        companyId: true,
        name: true,
        learningMode: true,
        sleepMode: true,
        sleepReason: true,
      },
    });
    if (!machine) return; // supprimee entre-temps : plus rien a ouvrir
    const event = await this.prisma.event.findUnique({ where: { id: job.eventId } });
    if (!event) return;

    // La regle est resolue UNE fois : elle designe a la fois les destinataires
    // de la validation (niveau 1) et l'echelle de l'ordre.
    const policy = await this.escalation.findMatchingRule({
      machineId: machine.id,
      priority: job.priority,
    });
    const level1UserIds = policy?.levels[0]?.users.map((u) => u.userId) ?? [];

    await this.onEpisodeTransition(machine, job.metric, 'opened', job.band, event, level1UserIds);
    try {
      await this.createAutoTicket(
        machine,
        event,
        job.priority,
        job.description,
        job.errorCode ?? undefined,
        policy,
      );
    } catch (err) {
      // Reessai apres un ordre deja cree (l'echec a eu lieu plus loin, dans
      // l'escalade par exemple) : l'ordre existe, le travail est fait. Le
      // niveau 1 manquant, s'il manque, est repris par le passage d'escalade.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        this.logger.warn(`Ordre deja cree pour l'evenement ${job.eventId} — reessai sans effet`);
        return;
      }
      throw err;
    }
  }

  /**
   * Ouvre / ferme une demande de validation au rythme des episodes.
   *
   * `opened`  -> on POSE la question, routee vers les techniciens assignes.
   * `cleared` -> on FERME la fenetre capteurs, sans fermer la question : la
   *              machine est repartie, mais on ignore toujours si la panne
   *              etait reelle. C'est justement ce qu'on demande.
   *
   * SHADOW et sleepMode sont exclus, pour la meme raison qu'aucun ordre n'y
   * est cree : on ne derange pas un technicien pour une machine dont on sait
   * qu'elle n'est pas en service. La consequence — ces periodes ne produisent
   * pas d'etiquettes — est assumee et documentee.
   *
   * Best effort : une demande qui echoue ne doit jamais empecher la creation
   * de l'ordre de reparation, qui est le chemin d'exploitation.
   */
  private async onEpisodeTransition(
    machine: any,
    metric: string,
    transition: string,
    /**
     * Bande PRECISE du classifieur au moment de la transition.
     *
     * Lue seulement sur `opened` : sur `cleared` elle porte l'etat NORMAL
     * (RUNNING, GREEN…), ce qui est exact mais sans emploi — la fenetre est
     * deja etiquetee par la bande qui l'a ouverte.
     */
    band: string,
    event?: { id?: string },
    /** Techniciens du niveau 1 de la regle d'escalade ; vide = repli MachineTechnician. */
    targetUserIds: string[] = [],
  ) {
    if (transition !== 'opened' && transition !== 'cleared') return;
    if (machine.learningMode === 'SHADOW' || machine.sleepMode === true) return;

    try {
      if (transition === 'opened') {
        await this.validation.open({
          kind: 'FAULT_REAL',
          machineId: machine.id,
          companyId: machine.companyId,
          metric: metric as any,
          windowStart: new Date(),
          detectedEventType: band,
          eventId: event?.id ?? null,
          targetUserIds,
        });
      } else {
        await this.validation.closeWindow(machine.id, metric as any, new Date());
      }
    } catch (err) {
      this.logger.error(
        `Demande de validation (${metric}, ${transition}) impossible : ${(err as Error).message}`,
      );
    }
  }

  /**
   * Ce qu'on fait des verdicts du modele. VIDE en mode `shadow`.
   *
   * ANTI-REBOND. Les fenetres durent 60 s et glissent de 10 s : un defaut
   * soutenu produit un `alert` toutes les 10 s, avec 83 % de recouvrement.
   * Sans episode, une seule panne ouvrirait une dizaine d'ordres. On passe
   * donc par le MEME registre que le detecteur a seuils, sous la cle
   * `ML_CURRENT` — valeur reservee dans `SensorType` exactement pour ca :
   * partager `CURRENT` ferait que l'episode du modele et l'episode « 9 A
   * depasses » se masqueraient mutuellement, alors qu'on veut pouvoir les
   * COMPARER.
   *
   * Consequence de duree, a connaitre : l'episode ne se ferme qu'une fois que
   * les fenetres ont fini de balayer le defaut, soit ~60 s apres sa fin, et le
   * rearmement de 30 s s'ajoute par-dessus. Deux ordres ML pour la meme
   * machine sont donc espaces d'au moins ~90 s.
   *
   * Meilleur effort, comme `onEpisodeTransition` : appele depuis un `.then`
   * non attendu, cette methode ne doit jamais rejeter.
   */
  private async onMlVerdicts(machine: any, verdicts: MlWindowVerdict[]) {
    for (const verdict of verdicts) {
      try {
        const transition = this.episodes.observe(
          machine.id,
          'ML_CURRENT',
          verdict.alert,
        );

        // Le seuil couvrait-il la fenetre que le modele vient de juger ?
        //
        // La question porte sur la DUREE de la fenetre et non sur l'instant
        // present : le verdict arrive ~60 s apres le debut du defaut, quand
        // l'episode a seuils peut deja etre clos.
        //
        // BASE DE TEMPS : horloge SERVEUR, pas `verdict.windowStart`. Ce
        // dernier est un horodatage APPAREIL, et le registre d'episodes
        // horodate avec `Date.now()`. Les comparer melangerait deux bases dont
        // l'ecart mesure ici atteint 136,5 s — plus qu'une fenetre entiere, ce
        // qui ferait taire le modele pour toute panne a seuils vieille de
        // moins de trois minutes.
        //
        // La fenetre se ferme a l'instant ou sa derniere trame est ingeree :
        // les `windowSeconds` d'horloge serveur qui precedent sont donc la
        // periode pendant laquelle ses trames sont arrivees, quel que soit le
        // decalage constant entre appareil et serveur.
        const covered = this.episodes.wasFaultedSince(
          machine.id,
          'CURRENT',
          Date.now() - verdict.windowSeconds * 1000,
        );

        switch (decideMlAlert(transition, covered)) {
          case 'suppressed-by-threshold':
            // Pas un rejet : le modele a CONFIRME un defaut deja pris en
            // charge. Le fait reste lisible dans `MlWindowScore`
            // (`alert = true`, `mode = 'ACTIVE'`) ; ce qu'on refuse est le
            // second ordre pour la meme panne.
            this.logger.log(
              `[ML] ${machine.name} — anomalie confirmee par le modele ` +
                `(score ${verdict.anomalyScore.toFixed(3)} > ${verdict.threshold.toFixed(3)}), ` +
                `le detecteur a seuils couvre deja cet episode : aucun ordre supplementaire`,
            );
            break;

          case 'open':
            await this.openMlEpisode(machine, verdict);
            break;

          case 'close':
            await this.onEpisodeTransition(
              machine,
              'ML_CURRENT',
              'cleared',
              'ANOMALY',
            );
            break;

          case 'none':
            break;
        }
      } catch (err) {
        this.logger.error(
          `[ML] verdict ignore pour ${machine.name ?? machine.id} : ${(err as Error).message}`,
        );
      }
    }
  }

  /**
   * Ouvre l'episode ML : evenement dedie, question au terrain, ordre.
   *
   * L'EVENEMENT EST DEDIE, et ce n'est pas cosmetique. `RepairOrder.eventId`
   * est `@unique` : reutiliser le releve capteur qui a clos la fenetre ferait
   * collision des que le detecteur a seuils a ouvert un ordre sur ce meme
   * releve. Un evenement `ML_CURRENT` propre evite la collision ET donne la
   * provenance — `event.sensorType` distingue un ordre du modele d'un ordre de
   * seuil, sans ajouter de colonne a `RepairOrder`.
   */
  private async openMlEpisode(machine: any, verdict: MlWindowVerdict) {
    const event = await this.createEvent(
      machine.id,
      'ML_CURRENT',
      {
        anomalyScore: verdict.anomalyScore,
        threshold: verdict.threshold,
        modelVersion: verdict.modelVersion,
        windowStart: verdict.windowStart.toISOString(),
        windowEnd: verdict.windowEnd.toISOString(),
        mean: verdict.mean,
        deviation: verdict.deviation,
      },
      'ANOMALY',
    );


    // Ce que la phrase dit, et ce qu'elle ne dit pas. Elle nomme le mecanisme
    // reel — un score appris compare a un seuil — et le modele qui l'a produit.
    // Elle ne pretend pas que le modele « comprend » la panne : il signale une
    // fenetre qui ne ressemble pas a la marche normale de CETTE machine.
    const description =
      `Anomalie detectee par le modele (IsolationForest ${verdict.modelVersion}) : ` +
      `score ${verdict.anomalyScore.toFixed(3)} > seuil ${verdict.threshold.toFixed(3)}, ` +
      `moyenne ${verdict.mean.toFixed(2)} A sur une fenetre de 60 s. ` +
      `Le detecteur a seuils n'a rien signale sur cette fenetre.`;

    // HIGH et non CRITICAL : un ecart appris est une preuve plus faible qu'un
    // depassement mesure de 9 A. `createAutoTicket` est reutilise TEL QUEL —
    // rodage, sommeil, politique d'escalade, fiche de connaissance et
    // instantane capteurs s'appliquent donc a l'identique.
    await this.faultOpened(machine, event, 'ML_CURRENT', 'ANOMALY', {
      priority: 'HIGH',
      description,
      errorCode: 'ML_ANOMALY_CURRENT',
    });
  }

  private async createAutoTicket(
    machine: any,
    event: any,
    priority: string,
    description: string,
    errorCode?: string,
    /** Regle deja resolue par l'appelant ; `undefined` = a resoudre ici. */
    resolvedPolicy?: Awaited<ReturnType<EscalationService['findMatchingRule']>>,
  ) {
    // ============================================
    // SHADOW MODE - Apprentissage silencieux
    // ============================================
    if (machine.learningMode === 'SHADOW') {
      this.logger.log(`[SHADOW] ${machine.name} en mode rodage — événement enregistré, PAS de ticket créé`);
      // Incrémenter le compteur d'événements observés
      await this.prisma.machine.update({
        where: { id: machine.id },
        data: { shadowEventsCount: { increment: 1 } },
      });
      return null;
    }

    // ============================================
    // SLEEP MODE - Maintenance lourde
    // ============================================
    if (machine.sleepMode === true) {
      this.logger.log(`[SLEEP] ${machine.name} en sommeil (${machine.sleepReason || 'maintenance'}) — événement ignoré`);
      return null;
    }

    // Plus aucune déduplication ICI : l'appelant n'entre dans cette méthode que
    // sur un front montant, un épisode par (machine, métrique). Les deux
    // verrous précédents la doublaient — et le second, « un seul ordre ouvert
    // par machine », faisait bien pire que dédupliquer : il SUPPRIMAIT la
    // deuxième panne de la journée tant que la première n'était pas close.
    // Deux pannes distinctes doivent donner deux ordres, même si le premier
    // est encore ouvert.

    // ============================================
    // POLITIQUE D'ESCALADE — visibilite AVANT blocage
    // ============================================
    //
    // L'escalade devient le SEUL chemin de notification : une machine sans
    // regle ne previendra personne. Et comme l'etiquette d'apprentissage nait
    // desormais a la RESOLUTION d'un ordre, une machine mal configuree cesse
    // silencieusement d'alimenter le jeu de donnees — la telemetrie continue
    // d'arriver, et rien ne le signale.
    //
    // ON SIGNALE D'ABORD, ON REFUSE MAINTENANT. Le WARN a precede le blocage
    // d'un lot entier, le temps que l'encart « machines sans politique » du
    // dashboard soit lu et que les regles du parc soient converties. Aucune
    // machine EMETTRICE n'est aujourd'hui sans politique — la bascule ne coupe
    // donc aucun flux vivant.
    //
    // CE QUI N'EST PAS PERDU. L'`Event` a deja ete ecrit plus haut : la
    // telemetrie et la trace de la panne survivent intactes. On refuse
    // seulement d'OUVRIR UN ORDRE que personne ne recevra — un ordre sans
    // destinataire n'est pas une alerte, c'est une ligne qui vieillit.
    const policy =
      resolvedPolicy !== undefined
        ? resolvedPolicy
        : await this.escalation.findMatchingRule({ machineId: machine.id, priority });
    if (!policy) {
      this.logger.error(
        `[ESCALADE MANQUANTE] Ordre REFUSE — ${machine.name} (societe ${machine.companyId}) : ` +
          `aucune politique d'escalade ne correspond a cette machine, personne ne serait prevenu. ` +
          `Le releve et l'evenement sont conserves. ` +
          `Configurez une regle dans Reglages > Escalade, section « machines sans politique ».`,
      );
      return null;
    }

    // Chercher dans la base de connaissances
    const knowledgeHint = await this.kbHints.fetchHint(errorCode, machine);

    // Construire le snapshot capteurs
    const sensorSnapshot = await this.snapshot.build(machine.id, event?.sensorType);

    const ticket = await this.prisma.repairOrder.create({
      data: {
        machineId: machine.id,
        eventId: event.id,
        priority: priority as any,
        description: description + knowledgeHint,
        errorCode,
        sensorSnapshot,
      },
      // Même forme que GET /tickets : le ticket part en temps réel avec sa
      // relation `machine`, sinon le dashboard affiche « undefined » jusqu'au
      // refresh (le socket ne portait que `machineId`, pas l'objet machine).
      include: { machine: true, assignedTo: true, escalations: true },
    });

    this.logger.log(`Ticket AUTO créé: ${ticket.id} | ${machine.name} | ${priority} | ${description}`);
        this.wsGateway.emitNewTicket(machine.companyId, ticket);
    // Déclencher l'escalade niveau 1
    // La politique vient d'etre trouvee pour CE ticket : pas de second
    // rapprochement.
    await this.ladder.start(ticket.id, policy);

    return ticket;
  }

  /**
   * Reset manuel de l'etat d'erreur d'une machine (bouton « Reinitialiser /
   * Acquitter »). CONDITION-DRIVEN, jamais de minuterie : on cloture les
   * episodes ouverts et on repasse la machine en IDLE (efface le badge ERREUR).
   * L'etat continue de suivre les lectures — si le device emet encore la panne,
   * la prochaine lecture en bande la remet en ERROR (nouvel episode passe le
   * cooldown anti-rebond).
   */
  async resetMachineState(machineId: string, user: AuthUser) {
    const machine = await this.prisma.machine.findUnique({
      where: { id: machineId },
      select: { id: true, companyId: true, name: true },
    });
    // Scoping societe : un CLIENT_ADMIN ne reinitialise que ses machines. 404
    // (et non 403) pour ne pas divulguer l'existence d'une machine d'une autre
    // societe.
    if (!machine || (user.role !== 'SUPER_ADMIN' && machine.companyId !== user.companyId)) {
      throw new NotFoundException('Machine introuvable');
    }

    this.episodes.acknowledge(machineId);
    await this.prisma.machine.update({
      where: { id: machineId },
      data: { status: 'IDLE' },
    });

    // Cinquieme ecrivain de `Machine.status`, et le seul declenche par un
    // humain. Sur une machine qui TOURNE, ce bouton ecrit `IDLE` sans rien
    // mesurer : la periode qui en decoule est donc reelle mais DECLAREE, et
    // `openedBy: 'reset'` est ce qui permettra plus tard d'expliquer un arret
    // qui n'a aucune cause capteur — plutot que de le laisser mysterieux.
    //
    // Les deux contributions vont ensemble : l'acquittement ci-dessus vient
    // d'eteindre tous les episodes, donc la panne tombe dans le meme geste.
    void this.stateRecorder.recordSensorFrame(
      machineId,
      'IDLE',
      { planned: false, faulted: false },
      'reset',
    );
    const updated = await this.prisma.machine.findUnique({
      where: { id: machineId },
      include: MACHINE_REALTIME_VIEW,
    });
    if (updated)
        this.wsGateway.emitMachineUpdate(
          updated.companyId,
        withJetsonPresence(updated, (id) => this.liveness.thresholdFor(id)),
      );
    this.logger.log(`[RESET] ${machine.name}: etat reinitialise (IDLE), episodes clotures`);
    return updated;
  }
}
