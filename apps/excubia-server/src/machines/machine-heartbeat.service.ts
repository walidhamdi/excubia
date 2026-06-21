import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Reads JetsonHeartbeat rows and decorates them with online/offline status
 * derived from `lastSeenAt`. Extracted from MachinesService verbatim; behavior
 * preserved byte-for-byte from machines.service.ts:83-107.
 */
@Injectable()
export class MachineHeartbeatService {
  constructor(private prisma: PrismaService) {}

  async getHeartbeat(machineId: string) {
    const hb = await this.prisma.jetsonHeartbeat.findUnique({
      where: { machineId },
    });
    if (!hb) return { online: false, reason: 'no_heartbeat' };
    const ageSeconds = Math.floor((Date.now() - new Date(hb.lastSeenAt).getTime()) / 1000);
    const online = ageSeconds < 120; // offline si > 2 min
    return {
      ...hb,
      ageSeconds,
      online,
      status: online ? 'online' : 'offline',
    };
  }

  async getAllHeartbeats() {
    const hbs = await this.prisma.jetsonHeartbeat.findMany({
      include: { machine: true },
    });
    return hbs.map(hb => {
      const ageSeconds = Math.floor((Date.now() - new Date(hb.lastSeenAt).getTime()) / 1000);
      const online = ageSeconds < 120;
      return { ...hb, ageSeconds, online, status: online ? 'online' : 'offline' };
    });
  }
}
