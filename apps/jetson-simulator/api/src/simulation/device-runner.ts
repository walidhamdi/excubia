import { Logger } from '@nestjs/common';
import mqtt, { type MqttClient } from 'mqtt';
import {
  ENROLL_PATH,
  ENROLL_SECRET_HEADER,
  COMPANY_TOKEN_HEADER,
  type EnrollResponse,
  buildEnrollRequest,
  buildHeartbeat,
  buildSensorPayload,
  heartbeatTopic,
  sensorTopic,
} from '../contract/device-contract';
import { generateReading, meanOf, type AnomalyMode } from './reading-generator';
import { streamFor } from './random';
import { randomUUID } from 'node:crypto';
import { faultStateAt, type FaultPhase, type FaultState } from './fault-schedule';

/** Cadence de re-enrolement d'un boitier detecte, en attente de reclamation. */
const CLAIM_WATCH_MS = 30_000;

export interface RunnerSensor {
  id: string;
  type: string;
  unit: string | null;
  publishIntervalMs: number;
  baselineMin: number;
  baselineMax: number;
  noise: number;
  /** Coefficient de memoire AR(1). Voir reading-generator.ts. */
  phi: number;
  anomalyMode: AnomalyMode;
  anomalyFactor: number;
  faultValue: number | null;
  /** Planification — voir fault-schedule.ts. */
  faultArmedAt: Date | string | null;
  faultAfterSec: number;
  faultDurationSec: number | null;
  faultRepeatSec: number | null;
  enabled: boolean;
}

export interface RunnerConfig {
  id: string;
  label: string;
  matricule: string | null;
  mqttHost: string;
  mqttPort: number;
  apiUrl: string;
  enrollmentSecret: string;
  /** Jeton de societe Excubia — enrolement automatique. Null = code d'appairage. */
  companyToken?: string | null;
  heartbeatIntervalMs: number;
  /** Graine de l'alea. Null = non reproductible (comportement d'avant). */
  seed: number | null;
  sensors: RunnerSensor[];
}

/**
 * Ce qu'un episode de panne fait savoir au dehors.
 *
 * Le runner N'ECRIT PAS en base — il n'y a pas acces, et c'est voulu : c'est ce
 * qui le garde testable sans base. `SimulationService` detient Prisma et lui
 * injecte deja `onLog` et `onMatricule` ; ceci suit le meme motif.
 */
export type FaultEpisodeEvent =
  | {
      kind: 'opened';
      episodeId: string;
      jetsonId: string;
      matricule: string | null;
      sensorId: string;
      sensorType: string;
      faultMode: string;
      /** CALCULE par `faultStateAt`, pas observe au tick. */
      startedAt: Date;
    }
  | { kind: 'closed'; episodeId: string; endedAt: Date };

export interface LogLine {
  at: string;
  jetsonId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

/**
 * Un boîtier simulé, en vie.
 *
 * Reproduit la séquence du vrai edge : enrôlement HTTP, puis publications MQTT
 * jusqu'à l'arrêt. Un client MQTT par boîtier, comme sur le terrain — les
 * mutualiser ferait qu'Excubia verrait une seule connexion pour toute la
 * flotte, ce qui n'est pas ce qu'on veut tester.
 */
export class DeviceRunner {
  private readonly logger = new Logger(DeviceRunner.name);
  private client: MqttClient | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private claimTimer: NodeJS.Timeout | null = null;
  private readonly sensorTimers = new Map<string, NodeJS.Timeout>();
  private readonly ticks = new Map<string, number>();
  /** Derniere phase connue par capteur, pour ne journaliser que les bascules. */
  private readonly faultPhases = new Map<string, FaultPhase>();
  /**
   * Numero de tick auquel la panne EN COURS a commence, par capteur.
   *
   * La derive se calcule a partir de ce point, pas du demarrage du boitier :
   * son ampleur est proportionnelle au nombre de ticks, et compter depuis le
   * demarrage faisait sauter au maximum des l'armement sur un appareil allume
   * depuis un moment — une derive instantanee n'est plus une derive.
   */
  private readonly faultStartTicks = new Map<string, number>();
  /**
   * Derniere valeur VRAIE du processus, par capteur — la MEMOIRE de l'AR(1).
   *
   * Initialisee paresseusement a mu : le signal demarre stable, sans
   * transitoire d'amorcage qu'un detecteur d'anomalie prendrait pour un
   * evenement.
   *
   * Alimentee par `sample.process` et JAMAIS par `sample.emit` : une panne de
   * donnee (dropout) ne doit pas empoisonner la memoire du processus, qui lui
   * continue de tourner dessous.
   */
  private readonly prevValues = new Map<string, number>();
  /**
   * Episode EN COURS par capteur : sensorId -> episodeId.
   *
   * L'identifiant est genere ICI a l'ouverture et rendu a la fermeture, si bien
   * que le service n'a AUCUNE recherche a faire — pas de
   * `findFirst({ endedAt: null })` qui pourrait tomber sur la mauvaise ligne.
   */
  private readonly episodeIds = new Map<string, string>();
  /** Un flux d'alea par capteur, derive de la graine du boitier. */
  private readonly streams = new Map<string, () => number>();
  private startedAt = 0;
  /** Pause : le device reste connecté mais cesse de publier. */
  private paused = false;

  constructor(
    private config: RunnerConfig,
    private readonly onLog: (line: LogLine) => void,
    private readonly onMatricule: (jetsonId: string, matricule: string) => Promise<void>,
    private readonly onFaultEpisode: (event: FaultEpisodeEvent) => Promise<void>,
  ) {}

  /**
   * Journalise les seuls CHANGEMENTS de phase.
   *
   * Une ligne à chaque publication noierait la console ; ce qu'on veut lire,
   * c'est l'instant où le boîtier bascule — et son retour.
   */
  private async logFaultTransition(sensor: RunnerSensor, state: FaultState) {
    const previous = this.faultPhases.get(sensor.id);
    if (previous === state.phase) return;
    this.faultPhases.set(sensor.id, state.phase);
    // Premier passage : on n'annonce rien pour un capteur déjà sain, sinon
    // chaque démarrage produirait une ligne « retour à la normale » qui ne
    // correspond à aucun retour.
    if (previous === undefined && state.phase !== 'faulted') return;

    if (state.phase === 'faulted') {
      const until = state.secondsLeft ? ` pendant ${state.secondsLeft} s` : " jusqu'à réinitialisation";
      this.log('error', `${sensor.type} → PANNE (${sensor.anomalyMode})${until}`);

      const episodeId = randomUUID();
      this.episodeIds.set(sensor.id, episodeId);
      // `state.episode.startedAtMs` est l'instant EXACT du declenchement, deduit
      // du plan. `Date.now()` serait l'instant du TICK — jusqu'a
      // `publishIntervalMs` plus tard, soit 2 s de flou dans une reference qui
      // n'a aucune raison d'en avoir.
      await this.emitEpisode({
        kind: 'opened',
        episodeId,
        jetsonId: this.config.id,
        matricule: this.config.matricule,
        sensorId: sensor.id,
        sensorType: sensor.type,
        faultMode: sensor.anomalyMode,
        startedAt: new Date(state.episode?.startedAtMs ?? Date.now()),
      });
    } else if (previous === 'faulted') {
      this.log('info', `${sensor.type} → retour à la normale`);
      await this.closeEpisode(sensor.id, new Date());
    }
  }

  /**
   * Ferme l'episode en cours d'un capteur, s'il y en a un.
   *
   * La fin est OBSERVEE, la ou le debut est calcule : une panne peut se
   * terminer autrement que prevu — desarmement, arret du runner — et seul
   * l'instant reel decrit ce qui s'est passe.
   */
  private async closeEpisode(sensorId: string, endedAt: Date) {
    const episodeId = this.episodeIds.get(sensorId);
    if (!episodeId) return;
    this.episodeIds.delete(sensorId);
    await this.emitEpisode({ kind: 'closed', episodeId, endedAt });
  }

  /**
   * BEST EFFORT. Un boitier qui cesserait d'emettre parce qu'il n'a pas pu
   * ecrire un journal serait un mauvais boitier.
   */
  private async emitEpisode(event: FaultEpisodeEvent) {
    try {
      await this.onFaultEpisode(event);
    } catch (err) {
      this.log('warn', `Episode non enregistre : ${(err as Error).message}`);
    }
  }

  /**
   * Le flux d'alea d'un capteur.
   *
   * Sans graine on retombe sur `Math.random` — le comportement d'avant. Avec,
   * chaque capteur tire dans SA suite : un flux unique partage ferait dependre
   * les valeurs de l'ordre d'ordonnancement des timers, et la reproductibilite
   * ne serait qu'apparente.
   */
  private streamFor(sensorId: string): () => number {
    if (this.config.seed === null || this.config.seed === undefined) return Math.random;
    let stream = this.streams.get(sensorId);
    if (!stream) {
      stream = streamFor(this.config.seed, sensorId);
      this.streams.set(sensorId, stream);
    }
    return stream;
  }

  private log(level: LogLine['level'], message: string) {
    this.onLog({ at: new Date().toISOString(), jetsonId: this.config.id, level, message });
  }

  /**
   * Enrôlement, puis connexion et publications.
   *
   * L'enrôlement précède la connexion MQTT : sans matricule il n'y a pas de
   * topic sur lequel publier. C'est aussi l'ordre du vrai edge.
   */
  async start(): Promise<void> {
    this.startedAt = Date.now();
    this.paused = false;

    const matricule = await this.enroll();
    this.config = { ...this.config, matricule };

    await this.connect();
    this.scheduleHeartbeat();
    this.scheduleSensors();
    this.scheduleClaimWatch();
  }

  /**
   * Tant qu'il n'est que DETECTE, le boitier se represente periodiquement :
   * c'est ainsi qu'il apprend qu'un admin l'a reclame (son code disparait de
   * l'ecran) — comme un vrai boitier qui interroge sa plateforme. 30 s reste
   * loin du plafond d'enrolement (30/min par IP) meme avec une dizaine de
   * boitiers simules derriere la meme adresse.
   */
  private scheduleClaimWatch() {
    if (this.claimTimer) clearInterval(this.claimTimer);
    this.claimTimer = null;
    if (this.enrollStatus !== 'DETECTED') return;
    this.claimTimer = setInterval(() => {
      this.enroll()
        .then(() => {
          if (this.enrollStatus !== 'DETECTED') {
            this.log('info', `Reclame dans Excubia — statut ${this.enrollStatus}`);
            this.scheduleClaimWatch();
          }
        })
        .catch((err) => this.log('warn', (err as Error).message));
    }, CLAIM_WATCH_MS);
  }

  private async enroll(): Promise<string> {
    const body = buildEnrollRequest({
      matricule: this.config.matricule ?? undefined,
      name: this.config.label,
      jetsonIp: this.localIp(),
      sensors: this.config.sensors.filter((s) => s.enabled).map((s) => s.type),
    });

    const url = `${this.config.apiUrl}${ENROLL_PATH}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [ENROLL_SECRET_HEADER]: this.config.enrollmentSecret,
          ...(this.config.companyToken ? { [COMPANY_TOKEN_HEADER]: this.config.companyToken } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      // `fetch` échoue AVANT toute réponse HTTP : rien n'écoute, DNS muet,
      // port fermé. Node résume tout ça par « fetch failed », qui ne dit ni
      // quelle adresse a été tentée ni ce qu'on cherchait à y faire — donc
      // rien d'actionnable. On nomme les deux.
      const cause = (err as { cause?: { code?: string } }).cause?.code;
      throw new Error(
        `Excubia injoignable a ${url}` +
          (cause ? ` (${cause})` : '') +
          '. Verifiez que le serveur tourne et que « Cible » pointe sur la bonne adresse.',
      );
    }

    if (!res.ok) {
      const detail = await res.text();
      // Message explicite : un 401 ici signifie presque toujours que le secret
      // du simulateur et celui d'Excubia diffèrent.
      throw new Error(`Enrolement refuse (HTTP ${res.status}) : ${detail.slice(0, 200)}`);
    }

    const enrolled = (await res.json()) as EnrollResponse;
    // Re-enrolement periodique (cf. `scheduleClaimWatch`) : ne journaliser que
    // ce qui change, sinon le journal se remplit d'une ligne toutes les 30 s.
    const changed =
      enrolled.status !== this.enrollStatus || (enrolled.pairingCode ?? null) !== this.pairingCode;
    this.enrollStatus = enrolled.status;
    this.pairingCode = enrolled.pairingCode ?? null;
    if (changed) this.log('info', `Enrole — matricule ${enrolled.matricule} (${enrolled.status})`);
    if (changed && this.pairingCode) {
      // Ce qu'un vrai boitier afficherait sur son ecran ou son etiquette.
      this.log('info', `Code d'appairage : ${this.pairingCode} — a saisir dans Excubia (onglet Boitier de la machine)`);
    }

    // Premier démarrage : Excubia vient d'attribuer le matricule, on le
    // persiste pour que le prochain démarrage se represente au lieu de créer
    // un second boîtier.
    if (enrolled.matricule !== this.config.matricule) {
      await this.onMatricule(this.config.id, enrolled.matricule);
    }
    return enrolled.matricule;
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `mqtt://${this.config.mqttHost}:${this.config.mqttPort}`;
      // Pas d'identifiants : le mosquitto d'Excubia est en allow_anonymous,
      // exactement comme celui auquel parle le vrai edge.
      this.client = mqtt.connect(url, { reconnectPeriod: 5000, connectTimeout: 8000 });

      this.client.once('connect', () => {
        this.log('info', `Connecte au broker ${url}`);
        resolve();
      });
      this.client.once('error', (err) => {
        this.log('error', `MQTT : ${err.message}`);
        reject(err);
      });
    });
  }

  private publish(topic: string, payload: unknown) {
    if (!this.client?.connected || this.paused) return;
    // QoS 0, retain false — les valeurs par défaut de paho côté edge.
    this.client.publish(topic, JSON.stringify(payload));
  }

  private scheduleHeartbeat() {
    const send = () => {
      const matricule = this.config.matricule;
      if (!matricule) return;
      const payload = buildHeartbeat({
        matricule,
        label: this.config.label,
        uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
        // Valeurs plausibles d'un Jetson au repos. Le simulateur n'a pas de
        // capteur thermique : inventer une courbe réaliste n'apporterait rien
        // et ferait croire à une mesure.
        cpuTempC: 45 + Math.random() * 10,
        cpuPercent: 5 + Math.random() * 20,
        memoryPercent: 30 + Math.random() * 20,
        camerasConfigured: this.config.sensors.some((s) => s.type === 'vision') ? 1 : 0,
        ocrActive: this.config.sensors.some((s) => s.type === 'vision' && s.enabled),
      });
      this.publish(heartbeatTopic(matricule), payload);
      this.log('info', `heartbeat — uptime ${payload.uptime_seconds}s`);
    };

    send(); // immédiat : le boîtier doit apparaître en ligne sans attendre 30 s
    this.heartbeatTimer = setInterval(send, this.config.heartbeatIntervalMs);
  }

  private scheduleSensors() {
    for (const sensor of this.config.sensors) {
      if (!sensor.enabled) continue;
      const timer = setInterval(() => this.publishSensor(sensor), sensor.publishIntervalMs);
      this.sensorTimers.set(sensor.id, timer);
    }
  }

  private async publishSensor(sensor: RunnerSensor) {
    const matricule = this.config.matricule;
    if (!matricule) return;

    const tick = (this.ticks.get(sensor.id) ?? 0) + 1;
    this.ticks.set(sensor.id, tick);

    // La panne n'est appliquée que DANS sa fenêtre. Hors fenêtre le capteur
    // émet sa baseline saine, quel que soit le mode configuré : c'est ce qui
    // rend le boîtier « sain par défaut, défaillant sur programmation ».
    const state = faultStateAt(sensor);
    const wasFaulted = this.faultPhases.get(sensor.id) === 'faulted';
    await this.logFaultTransition(sensor, state);

    // Entree en panne : on repart de zero pour la rampe de derive.
    if (state.phase === 'faulted' && !wasFaulted) this.faultStartTicks.set(sensor.id, tick);
    if (state.phase !== 'faulted') this.faultStartTicks.delete(sensor.id);

    const effective: RunnerSensor =
      state.phase === 'faulted' ? sensor : { ...sensor, anomalyMode: 'none' };
    const rampTick = tick - (this.faultStartTicks.get(sensor.id) ?? tick) + 1;

    // `vision` est EVENEMENTIEL, pas periodique : le vrai edge ne publie que
    // lorsque l'OCR lit un code erreur sur l'écran HMI. Il n'existe donc pas
    // de « vision saine » à émettre — et le payload vision porte toujours
    // `state: ERROR`, si bien qu'une publication périodique ouvrait un ordre
    // CRITICAL toutes les 30 s sans qu'aucune panne ait été demandée.
    // Hors fenêtre de panne, ce capteur se tait.
    if (sensor.type === 'vision' && state.phase !== 'faulted') return;

    const prev = this.prevValues.get(sensor.id) ?? meanOf(sensor);
    const sample = generateReading(effective, rampTick, prev, this.streamFor(sensor.id));

    // La memoire avance TOUJOURS, meme quand rien n'est publie. C'est ce qui
    // distingue une perte de paquet d'un arret du processus : a la reprise,
    // les valeurs sont justes — elles n'ont pas saute.
    this.prevValues.set(sensor.id, sample.process);

    // null = dropout : le capteur se tait. Publier zéro ferait croire à une
    // mesure nulle, ce qui est une information différente.
    if (sample.emit === null) {
      this.log('warn', `${sensor.type} — dropout (rien publie)`);
      return;
    }
    const reading = sample.emit;

    const payload = buildSensorPayload(sensor.type, reading, sensor.unit);
    this.publish(sensorTopic(matricule, sensor.type), payload);
    this.log('info', `${sensor.type} = ${reading.toFixed(2)}${sensor.unit ?? ''}`);
  }

  /** Met à jour la config à chaud, sans rupture de connexion. */
  applySensors(sensors: RunnerSensor[]) {
    this.config = { ...this.config, sensors };
    for (const timer of this.sensorTimers.values()) clearInterval(timer);
    this.sensorTimers.clear();
    this.scheduleSensors();
    this.log('info', `Capteurs recharges (${sensors.filter((s) => s.enabled).length} actif(s))`);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    this.log('warn', paused ? 'En pause — publications suspendues' : 'Reprise des publications');
  }

  async stop(): Promise<void> {
    // Sans ceci, un arret en pleine panne laisserait un episode OUVERT pour
    // toujours — une fenetre sans borne de fin, donc inexploitable.
    const now = new Date();
    for (const sensorId of [...this.episodeIds.keys()]) await this.closeEpisode(sensorId, now);

    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.claimTimer) clearInterval(this.claimTimer);
    this.claimTimer = null;
    for (const timer of this.sensorTimers.values()) clearInterval(timer);
    this.sensorTimers.clear();
    this.heartbeatTimer = null;
    // Déconnexion franche : Excubia le verra hors ligne au bout de 2 min,
    // exactement comme un boîtier débranché.
    await this.client?.endAsync();
    this.client = null;
    this.log('info', 'Arrete');
  }

  /** Statut renvoye par Excubia au dernier enrolement. */
  enrollStatus: EnrollResponse['status'] | null = null;
  /** Code d'appairage, tant que le boitier n'etait que detecte a l'enrolement. */
  pairingCode: string | null = null;

  get matricule(): string | null {
    return this.config.matricule;
  }

  /**
   * IP annoncée à l'enrôlement. Le simulateur tourne sur le poste de dev :
   * l'adresse est celle du poste, pas d'un appareil. Elle n'est de toute façon
   * qu'un `lastKnownIp` d'affichage — jamais une identité.
   */
  private localIp(): string {
    return process.env.SIMULATOR_ADVERTISED_IP ?? '127.0.0.1';
  }
}
