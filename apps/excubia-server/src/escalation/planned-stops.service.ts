import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';

/**
 * Owns the `PlannedStop` calendar: scheduled maintenance windows during which
 * a machine going IDLE/OFF is expected and does NOT trigger downtime alerts.
 *
 * Extracted from EscalationService (escalation.service.ts:327-403) verbatim.
 * Distinct domain per domain-map D9. Behavior preserved byte-for-byte.
 */
@Injectable()
export class PlannedStopsService {
  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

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
    return (await this.findActivePlannedStop(machineId)) !== null;
  }

  /**
   * L'arret planifie couvrant `at`, s'il existe — pas seulement « y en a-t-il un ».
   *
   * `isPlannedStop` ne rend qu'un booleen, ce qui suffit pour DECIDER mais pas
   * pour EXPLIQUER : l'enregistreur de periodes a besoin du `type` et de la
   * `description` pour poser un motif sur l'arret. Sans cette methode, il
   * refaisait la meme requete juste apres pour recuperer ce que celle-ci
   * venait de jeter.
   *
   * `at` est un parametre plutot qu'un `new Date()` en dur pour que la
   * resolution du motif soit testable, et pour qu'un rejeu d'historique
   * interroge le calendrier a la bonne date.
   */
  async findActivePlannedStop(machineId: string, at: Date = new Date()) {
    return this.prisma.plannedStop.findFirst({
      where: {
        machineId,
        startAt: { lte: at },
        endAt: { gte: at },
      },
      // Le plus recemment commence gagne : deux fenetres qui se chevauchent
      // signifient qu'on a redeclare par-dessus, et c'est la derniere
      // declaration qui exprime l'intention.
      orderBy: { startAt: 'desc' },
    });
  }
}
