import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { SimulationService } from '../simulation/simulation.service';
import { withFaultState } from '../simulation/with-fault-state';

interface JetsonInput {
  label?: string;
  /** Collé depuis Excubia si le boîtier y a été pré-déclaré ; sinon omis. */
  matricule?: string | null;
  mqttHost?: string;
  mqttPort?: number;
  apiUrl?: string;
  enrollmentSecret?: string;
  /** Jeton de societe Excubia (enrolement automatique). Vide = code d'appairage. */
  companyToken?: string | null;
  heartbeatIntervalMs?: number;
}

/**
 * CRUD des boîtiers simulés, plus leur démarrage / arrêt.
 *
 * Outil de développement local : pas d'authentification. Le durcissement est
 * hors périmètre, et en ajouter donnerait une fausse impression de sûreté sur
 * un binaire qui n'a pas vocation à quitter le poste.
 */
@Controller('jetsons')
export class JetsonsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly simulation: SimulationService,
    private readonly config: ConfigService,
  ) {}

  /** Défauts issus du `.env` : créer un boîtier ne doit pas demander 5 champs. */
  private defaults() {
    return {
      mqttHost: this.config.get<string>('MQTT_HOST', 'localhost'),
      mqttPort: Number(this.config.get<string>('MQTT_PORT', '1883')),
      apiUrl: this.config.get<string>('EXCUBIA_API_URL', 'http://localhost:3001'),
      enrollmentSecret: this.config.get<string>('DEVICE_ENROLLMENT_SECRET', ''),
    };
  }

  @Get('defaults')
  getDefaults() {
    return this.defaults();
  }

  @Get()
  async findAll() {
    const jetsons = await this.prisma.virtualJetson.findMany({
      include: { sensors: true },
      orderBy: { label: 'asc' },
    });
    // `running` vient de la mémoire du processus, pas de la colonne `status` :
    // après un redémarrage du simulateur, plus rien ne publie, et la vérité
    // est celle des runners vivants.
    return jetsons.map((j) => ({
      ...j,
      running: this.simulation.isRunning(j.id),
      ...this.simulation.enrollment(j.id),
      sensors: j.sensors.map(withFaultState),
    }));
  }

  @Get('logs')
  logs(@Query('jetsonId') jetsonId?: string) {
    return this.simulation.recentLogs(jetsonId);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const jetson = await this.prisma.virtualJetson.findUnique({
      where: { id },
      include: { sensors: true },
    });
    if (!jetson) return null;
    return { ...jetson, sensors: jetson.sensors.map(withFaultState) };
  }

  @Post()
  create(@Body() data: JetsonInput) {
    const d = this.defaults();
    return this.prisma.virtualJetson.create({
      data: {
        label: data.label?.trim() || 'Jetson virtuel',
        // Chaîne vide traitée comme absence : un matricule vide ferait
        // répondre 400 « matricule inconnu » à l'enrôlement.
        matricule: data.matricule?.trim() || null,
        mqttHost: data.mqttHost ?? d.mqttHost,
        mqttPort: data.mqttPort ?? d.mqttPort,
        apiUrl: data.apiUrl ?? d.apiUrl,
        enrollmentSecret: data.enrollmentSecret ?? d.enrollmentSecret,
        companyToken: data.companyToken?.trim() || null,
        heartbeatIntervalMs: data.heartbeatIntervalMs ?? 2000,
      },
      include: { sensors: true },
    });
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() data: JetsonInput) {
    return this.prisma.virtualJetson.update({
      where: { id },
      data: {
        ...(data.label !== undefined ? { label: data.label.trim() } : {}),
        ...(data.matricule !== undefined ? { matricule: data.matricule?.trim() || null } : {}),
        ...(data.mqttHost !== undefined ? { mqttHost: data.mqttHost } : {}),
        ...(data.mqttPort !== undefined ? { mqttPort: data.mqttPort } : {}),
        ...(data.apiUrl !== undefined ? { apiUrl: data.apiUrl } : {}),
        ...(data.enrollmentSecret !== undefined ? { enrollmentSecret: data.enrollmentSecret } : {}),
        ...(data.companyToken !== undefined ? { companyToken: data.companyToken?.trim() || null } : {}),
        ...(data.heartbeatIntervalMs !== undefined ? { heartbeatIntervalMs: data.heartbeatIntervalMs } : {}),
      },
      include: { sensors: true },
    });
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.simulation.stop(id).catch(() => undefined);
    return this.prisma.virtualJetson.delete({ where: { id } });
  }

  @Post(':id/start')
  start(@Param('id') id: string) {
    return this.simulation.start(id);
  }

  @Post(':id/stop')
  stop(@Param('id') id: string) {
    return this.simulation.stop(id);
  }

  @Post('start-all')
  startAll() {
    return this.simulation.startAll();
  }

  @Post('stop-all')
  stopAll() {
    return this.simulation.stopAll();
  }

  /** Suspend les publications sans couper la connexion (équivalent « off »). */
  @Post(':id/pause')
  pause(@Param('id') id: string, @Body() data: { paused: boolean }) {
    this.simulation.setPaused(id, !!data?.paused);
    return { id, paused: !!data?.paused };
  }
}
