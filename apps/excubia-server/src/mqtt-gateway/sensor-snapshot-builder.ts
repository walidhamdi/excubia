import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Builds the `sensorSnapshot` object embedded on each auto-created ticket:
 * trigger metadata + peak readings + a 30-event timeline of recent activity
 * for the machine.
 *
 * Extracted from MqttGatewayService verbatim (mqtt-gateway.service.ts:378-403).
 * Reference values (current 3.5, vibration 0.12, temperature 55) are
 * intentionally preserved inline — moving them to env config or a per-machine
 * setting is canonical Phase 4 hygiene and is out of scope for this phase.
 */
@Injectable()
export class SensorSnapshotBuilder {
  constructor(private prisma: PrismaService) {}

  async build(machineId: string, triggerSensorType: string | undefined) {
    // Récupérer les 30 derniers événements de cette machine (snapshot capteurs)
    const recentEvents = await this.prisma.event.findMany({
      where: { machineId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    return {
      triggerTime: new Date().toISOString(),
      triggerType: triggerSensorType || 'TOWER',
      reference: {
        current: 3.5,
        vibration: 0.12,
        temperature: 55,
      },
      peakValues: {
        current: Math.max(...recentEvents.filter(e => e.sensorType === 'CURRENT').map(e => (e.data as any)?.rms || 0), 0),
        vibration: Math.max(...recentEvents.filter(e => e.sensorType === 'VIBRATION').map(e => (e.data as any)?.anomaly_score || 0), 0),
      },
      timeline: recentEvents.reverse().map(e => ({
        time: e.createdAt,
        type: e.sensorType,
        state: e.state,
        data: e.data,
      })),
    };
  }
}
