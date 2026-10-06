import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DeviceRunner, type FaultEpisodeEvent, type LogLine, type RunnerSensor } from './device-runner';

const MAX_LOG_LINES = 500;

/**
 * Orchestre la flotte simulée : quels boîtiers tournent, et leur journal.
 *
 * Les runners vivent en mémoire, pas en base : un processus redémarré repart
 * avec tous les boîtiers arrêtés. C'est le comportement honnête — prétendre
 * qu'un device tourne alors que plus rien ne publie serait un mensonge d'état.
 */
@Injectable()
export class SimulationService implements OnModuleDestroy {
  private readonly logger = new Logger(SimulationService.name);
  private readonly runners = new Map<string, DeviceRunner>();
  private logs: LogLine[] = [];

  constructor(private readonly prisma: PrismaService) {}

  async onModuleDestroy() {
    await Promise.all([...this.runners.values()].map((r) => r.stop()));
  }

  private append(line: LogLine) {
    // Journal borné : un boîtier publiant toutes les 5 s remplirait la mémoire
    // en quelques heures.
    this.logs = [line, ...this.logs].slice(0, MAX_LOG_LINES);
  }

  recentLogs(jetsonId?: string): LogLine[] {
    return jetsonId ? this.logs.filter((l) => l.jetsonId === jetsonId) : this.logs;
  }

  isRunning(jetsonId: string): boolean {
    return this.runners.has(jetsonId);
  }

  async start(jetsonId: string) {
    if (this.runners.has(jetsonId)) return this.status(jetsonId);

    const jetson = await this.prisma.virtualJetson.findUnique({
      where: { id: jetsonId },
      include: { sensors: true },
    });
    if (!jetson) throw new NotFoundException('Jetson virtuel introuvable');

    const runner = new DeviceRunner(
      {
        id: jetson.id,
        label: jetson.label,
        matricule: jetson.matricule,
        mqttHost: jetson.mqttHost,
        mqttPort: jetson.mqttPort,
        apiUrl: jetson.apiUrl,
        enrollmentSecret: jetson.enrollmentSecret,
        companyToken: jetson.companyToken,
        heartbeatIntervalMs: jetson.heartbeatIntervalMs,
        seed: jetson.seed,
        sensors: jetson.sensors as unknown as RunnerSensor[],
      },
      (line) => this.append(line),
      async (id, matricule) => {
        await this.prisma.virtualJetson.update({ where: { id }, data: { matricule } });
      },
      (event) => this.recordFaultEpisode(event),
    );

    try {
      await runner.start();
      this.runners.set(jetsonId, runner);
      await this.prisma.virtualJetson.update({
        where: { id: jetsonId },
        data: { status: 'online', lastError: null, lastStartedAt: new Date() },
      });
    } catch (err) {
      // L'échec est CONSERVÉ en base : sans cela, l'UI afficherait « arrêté »
      // sans jamais dire pourquoi le démarrage n'a pas pris.
      const message = (err as Error).message;
      this.append({ at: new Date().toISOString(), jetsonId, level: 'error', message });
      await this.prisma.virtualJetson.update({
        where: { id: jetsonId },
        data: { status: 'stopped', lastError: message },
      });
      await runner.stop().catch(() => undefined);
      // Une erreur brute remonterait en 500 « Internal server error » et
      // l'UI n'afficherait que ça — alors que la cause est déjà connue et
      // écrite juste au-dessus. On la fait remonter jusqu'à l'écran.
      throw new ServiceUnavailableException(message);
    }

    return this.status(jetsonId);
  }

  async stop(jetsonId: string) {
    const runner = this.runners.get(jetsonId);
    if (runner) {
      await runner.stop();
      this.runners.delete(jetsonId);
    }
    await this.prisma.virtualJetson.update({
      where: { id: jetsonId },
      data: { status: 'stopped' },
    });
    return this.status(jetsonId);
  }

  async startAll() {
    const all = await this.prisma.virtualJetson.findMany({ select: { id: true } });
    const results = await Promise.allSettled(all.map((j) => this.start(j.id)));
    return {
      started: results.filter((r) => r.status === 'fulfilled').length,
      failed: results.filter((r) => r.status === 'rejected').length,
    };
  }

  async stopAll() {
    const ids = [...this.runners.keys()];
    await Promise.all(ids.map((id) => this.stop(id)));
    return { stopped: ids.length };
  }

  /** Recharge les capteurs d'un boîtier en marche, sans le déconnecter. */
  async refreshSensors(jetsonId: string) {
    const runner = this.runners.get(jetsonId);
    if (!runner) return;
    const sensors = await this.prisma.virtualSensor.findMany({ where: { jetsonId } });
    runner.applySensors(sensors as unknown as RunnerSensor[]);
  }

  /**
   * Ecrit la VERITE TERRAIN d'un episode de panne.
   *
   * Publique, et pas seulement parce que le runner l'appelle : c'est le seul
   * point ou une panne injectee devient un fait durable, et c'est donc ce qu'il
   * faut pouvoir tester sans monter un simulacre MQTT.
   *
   * A L'OUVERTURE on cree ; A LA FERMETURE on ne renseigne QUE `endedAt`. Une
   * ligne close ne doit plus bouger : c'est ce qui la rend utilisable comme
   * reference des semaines plus tard.
   */
  async recordFaultEpisode(event: FaultEpisodeEvent): Promise<void> {
    if (event.kind === 'opened') {
      await this.prisma.faultInjectionEpisode.create({
        data: {
          id: event.episodeId,
          jetsonId: event.jetsonId,
          matricule: event.matricule,
          sensorId: event.sensorId,
          sensorType: event.sensorType,
          faultMode: event.faultMode,
          startedAt: event.startedAt,
        },
      });
      this.logger.log(
        `[VERITE TERRAIN] episode ${event.episodeId.substring(0, 8)} ouvert — ` +
          `${event.sensorType} / ${event.faultMode} sur ${event.matricule ?? event.jetsonId}`,
      );
      return;
    }

    // `updateMany` et non `update` : un episode deja clos, ou disparu, ne doit
    // pas faire lever. La fermeture est best effort par nature — elle peut
    // arriver apres un redemarrage qui a perdu la carte en memoire.
    const { count } = await this.prisma.faultInjectionEpisode.updateMany({
      where: { id: event.episodeId, endedAt: null },
      data: { endedAt: event.endedAt },
    });
    if (count) this.logger.log(`[VERITE TERRAIN] episode ${event.episodeId.substring(0, 8)} clos`);
  }

  setPaused(jetsonId: string, paused: boolean) {
    this.runners.get(jetsonId)?.setPaused(paused);
  }

  private status(jetsonId: string) {
    const runner = this.runners.get(jetsonId);
    return { id: jetsonId, running: !!runner, matricule: runner?.matricule ?? null, ...this.enrollment(jetsonId) };
  }

  /** Ce qu'Excubia a repondu au dernier enrolement — memoire du runner. */
  enrollment(jetsonId: string) {
    const runner = this.runners.get(jetsonId);
    return {
      enrollStatus: runner?.enrollStatus ?? null,
      pairingCode: runner?.pairingCode ?? null,
    };
  }
}
