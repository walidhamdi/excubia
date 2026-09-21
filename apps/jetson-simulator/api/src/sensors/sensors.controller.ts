import { Body, Controller, Delete, Param, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SimulationService } from '../simulation/simulation.service';

interface SensorInput {
  type?: string;
  unit?: string | null;
  publishIntervalMs?: number;
  baselineMin?: number;
  /** Coefficient de memoire AR(1), [0, 0.99]. */
  phi?: number;
  baselineMax?: number;
  noise?: number;
  anomalyMode?: string;
  anomalyFactor?: number;
  faultValue?: number | null;
  faultAfterSec?: number;
  faultDurationSec?: number | null;
  faultRepeatSec?: number | null;
  enabled?: boolean;
}

/**
 * Capteurs d'un boîtier simulé.
 *
 * Toute écriture recharge le boîtier s'il tourne : injecter une anomalie doit
 * prendre effet immédiatement, sans redémarrage — c'est le geste central de
 * l'outil.
 */
@Controller('jetsons/:jetsonId/sensors')
export class SensorsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly simulation: SimulationService,
  ) {}

  @Post()
  async create(@Param('jetsonId') jetsonId: string, @Body() data: SensorInput) {
    const sensor = await this.prisma.virtualSensor.create({
      data: {
        jetsonId,
        type: data.type?.trim() || 'current',
        unit: data.unit ?? null,
        publishIntervalMs: data.publishIntervalMs ?? 2000,
        baselineMin: data.baselineMin ?? 0,
        phi: data.phi ?? 0.9,
        baselineMax: data.baselineMax ?? 100,
        noise: data.noise ?? 2,
        anomalyMode: data.anomalyMode ?? 'none',
        anomalyFactor: data.anomalyFactor ?? 3,
        enabled: data.enabled ?? true,
      },
    });
    await this.simulation.refreshSensors(jetsonId);
    return sensor;
  }

  @Put(':id')
  async update(
    @Param('jetsonId') jetsonId: string,
    @Param('id') id: string,
    @Body() data: SensorInput,
  ) {
    const sensor = await this.prisma.virtualSensor.update({
      where: { id },
      data: {
        ...(data.type !== undefined ? { type: data.type.trim() } : {}),
        ...(data.unit !== undefined ? { unit: data.unit } : {}),
        ...(data.publishIntervalMs !== undefined ? { publishIntervalMs: data.publishIntervalMs } : {}),
        ...(data.baselineMin !== undefined ? { baselineMin: data.baselineMin } : {}),
        ...(data.phi !== undefined ? { phi: data.phi } : {}),
        ...(data.baselineMax !== undefined ? { baselineMax: data.baselineMax } : {}),
        ...(data.noise !== undefined ? { noise: data.noise } : {}),
        ...(data.anomalyMode !== undefined ? { anomalyMode: data.anomalyMode } : {}),
        ...(data.anomalyFactor !== undefined ? { anomalyFactor: data.anomalyFactor } : {}),
        ...(data.faultValue !== undefined ? { faultValue: data.faultValue } : {}),
        ...(data.faultAfterSec !== undefined ? { faultAfterSec: data.faultAfterSec } : {}),
        ...(data.faultDurationSec !== undefined ? { faultDurationSec: data.faultDurationSec } : {}),
        ...(data.faultRepeatSec !== undefined ? { faultRepeatSec: data.faultRepeatSec } : {}),
        ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
      },
    });
    await this.simulation.refreshSensors(jetsonId);
    return sensor;
  }

  /**
   * Arme la panne programmee : le compte a rebours part MAINTENANT, avec le
   * delai et la duree deja enregistres sur le capteur.
   *
   * Trois verbes distincts plutot qu'un `PUT` qui accepterait une date : c'est
   * le serveur qui doit dater l'armement. Une horloge de navigateur en avance
   * de deux minutes declencherait la panne avant qu'on ait fini de la
   * configurer.
   */
  @Post(':id/arm')
  arm(@Param('jetsonId') jetsonId: string, @Param('id') id: string) {
    return this.setSchedule(jetsonId, id, { faultArmedAt: new Date() });
  }

  /** Declenche immediatement : arme avec un delai nul. */
  @Post(':id/trigger')
  trigger(@Param('jetsonId') jetsonId: string, @Param('id') id: string) {
    return this.setSchedule(jetsonId, id, { faultArmedAt: new Date(), faultAfterSec: 0 });
  }

  /** Retour au sain : desarme, sans toucher au type de panne configure. */
  @Post(':id/reset')
  reset(@Param('jetsonId') jetsonId: string, @Param('id') id: string) {
    return this.setSchedule(jetsonId, id, { faultArmedAt: null });
  }

  private async setSchedule(
    jetsonId: string,
    id: string,
    data: { faultArmedAt: Date | null; faultAfterSec?: number },
  ) {
    const sensor = await this.prisma.virtualSensor.update({ where: { id }, data });
    await this.simulation.refreshSensors(jetsonId);
    return sensor;
  }

  @Delete(':id')
  async remove(@Param('jetsonId') jetsonId: string, @Param('id') id: string) {
    const sensor = await this.prisma.virtualSensor.delete({ where: { id } });
    await this.simulation.refreshSensors(jetsonId);
    return sensor;
  }
}
