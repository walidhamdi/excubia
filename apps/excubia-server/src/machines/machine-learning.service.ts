import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';
import { MachineUpdateBroadcaster } from '../mqtt-gateway/machine-update-broadcaster';

/**
 * Owns the machine "learning mode" lifecycle (SHADOW → VALIDATION → ACTIVE)
 * and the derived learning status (progress %, days remaining, readiness).
 *
 * Extracted from MachinesService verbatim; behavior preserved byte-for-byte
 * from machines.service.ts:108-121 (setLearningMode) and 252-280
 * (getLearningStatus).
 */
@Injectable()
export class MachineLearningService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    // `learningMode` est lu par l'ingestion pour taire une machine en rodage.
    private targets: IngestTargetCache,
    private broadcaster: MachineUpdateBroadcaster,
  ) {}

  async setLearningMode(id: string, mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE', durationDays?: number) {
    const data: any = {
      learningMode: mode,
    };
    if (mode === 'SHADOW' || mode === 'VALIDATION') {
      data.learningStartedAt = new Date();
      if (durationDays) data.learningDurationDays = durationDays;
      if (mode === 'SHADOW') {
        data.shadowEventsCount = 0;
        data.shadowCyclesObserved = 0;
      }
    }
    const updated = await this.prisma.machine.update({ where: { id }, data });
    await this.targets.invalidateAll();
    await this.broadcaster.broadcast(id);
    return updated;
  }

  async getLearningStatus(id: string) {
    const machine = await this.prisma.machine.findUnique({ where: { id } });
    if (!machine) return null;
    const now = Date.now();
    const startedAt = machine.learningStartedAt ? new Date(machine.learningStartedAt).getTime() : now;
    const durationMs = (machine.learningDurationDays || 30) * 24 * 60 * 60 * 1000;
    const elapsedMs = now - startedAt;
    const remainingMs = Math.max(0, durationMs - elapsedMs);
    const progress = Math.min(100, Math.round((elapsedMs / durationMs) * 100));
    const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
    const ready = machine.learningMode === 'SHADOW' && progress >= 100;
    return {
      mode: machine.learningMode,
      progress,
      daysRemaining,
      durationDays: machine.learningDurationDays,
      eventsObserved: machine.shadowEventsCount,
      cyclesObserved: machine.shadowCyclesObserved,
      startedAt: machine.learningStartedAt,
      ready,
      sleepMode: machine.sleepMode,
      sleepReason: machine.sleepReason,
      sleepStartedAt: machine.sleepStartedAt,
      sleepDurationMinutes: machine.sleepDurationMinutes,
      sleepExpectedEndAt: machine.sleepExpectedEndAt,
      sleepAutoWake: machine.sleepAutoWake,
      sleepWokeAt: machine.sleepWokeAt,
    };
  }
}
