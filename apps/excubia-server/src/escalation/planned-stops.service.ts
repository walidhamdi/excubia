import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Owns the `PlannedStop` calendar: scheduled maintenance windows during which
 * a machine going IDLE/OFF is expected and does NOT trigger downtime alerts.
 *
 * Extracted from EscalationService (escalation.service.ts:327-403) verbatim.
 * Distinct domain per domain-map D9. Behavior preserved byte-for-byte.
 */
@Injectable()
export class PlannedStopsService {
  constructor(private prisma: PrismaService) {}

  async createPlannedStop(data: {
    machineId: string;
    type: 'SHIFT_CHANGE' | 'BREAK' | 'PREVENTIVE' | 'PRODUCTION_CHANGE' | 'CALIBRATION' | 'WEEKEND' | 'CUSTOM';
    description?: string;
    startAt: string;
    endAt: string;
    isRecurring?: boolean;
    recurrence?: string;
    createdBy: string;
  }) {
    return this.prisma.plannedStop.create({
      data: {
        ...data,
        startAt: new Date(data.startAt),
        endAt: new Date(data.endAt),
      },
      include: { machine: true },
    });
  }

  async getPlannedStops(machineId?: string) {
    return this.prisma.plannedStop.findMany({
      where: machineId ? { machineId } : {},
      include: { machine: true },
      orderBy: { startAt: 'asc' },
    });
  }

  async deletePlannedStop(id: string) {
    return this.prisma.plannedStop.delete({ where: { id } });
  }

  async isPlannedStop(machineId: string): Promise<boolean> {
    const stop = await this.prisma.plannedStop.findFirst({
      where: {
        machineId,
        startAt: { lte: new Date() },
        endAt: { gte: new Date() },
      },
    });
    return !!stop;
  }
}
