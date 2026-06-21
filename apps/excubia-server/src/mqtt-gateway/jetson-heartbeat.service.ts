import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Persists Jetson `heartbeat` MQTT messages to the JetsonHeartbeat table.
 * Verifies the machine exists, then upserts the heartbeat row with the
 * latest system metrics.
 *
 * Extracted from MqttGatewayService.handleHeartbeat verbatim
 * (mqtt-gateway.service.ts:426-465). Behavior preserved 100% — same
 * machine-existence check, same upsert payload, same warn/error logging.
 */
@Injectable()
export class JetsonHeartbeatService {
  private readonly logger = new Logger(JetsonHeartbeatService.name);

  constructor(private prisma: PrismaService) {}

  async handleHeartbeat(machineId: string, data: any) {
    try {
      // Vérifier que la machine existe
      const machine = await this.prisma.machine.findUnique({
        where: { id: machineId },
      });
      if (!machine) {
        this.logger.warn(`[HEARTBEAT] Machine inconnue: ${machineId}`);
        return;
      }

      // Upsert le dernier heartbeat en base
      await this.prisma.jetsonHeartbeat.upsert({
        where: { machineId },
        create: {
          machineId,
          uptimeSeconds: data.uptime_seconds || 0,
          cpuTempC: data.cpu_temp_c || null,
          cpuPercent: data.cpu_percent || null,
          memoryPercent: data.memory_percent || null,
          camerasConfigured: data.cameras_configured || 0,
          ocrActive: data.ocr_active || false,
          status: data.status || 'online',
          lastSeenAt: new Date(),
        },
        update: {
          uptimeSeconds: data.uptime_seconds || 0,
          cpuTempC: data.cpu_temp_c || null,
          cpuPercent: data.cpu_percent || null,
          memoryPercent: data.memory_percent || null,
          camerasConfigured: data.cameras_configured || 0,
          ocrActive: data.ocr_active || false,
          status: data.status || 'online',
          lastSeenAt: new Date(),
        },
      });
    } catch (err) {
      this.logger.error(`[HEARTBEAT] Erreur: ${(err as Error).message}`);
    }
  }
}
