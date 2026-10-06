import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { MachineStateRecorderService } from '../machine-state/machine-state-recorder.service';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';
import { MachineUpdateBroadcaster } from '../mqtt-gateway/machine-update-broadcaster';

/**
 * Owns the sleep / wake / wake-extend state machine and the per-machine sleep
 * history view. Behavior preserved byte-for-byte from MachinesService
 * (machines.service.ts:123-250).
 *
 * setSleepMode(sleep=false, …) historically delegated to wake() with the same
 * source. That delegation is preserved here; the public setSleepMode/wake/
 * wakeExtend/getSleepHistory signatures match the originals exactly.
 */
@Injectable()
export class MachineSleepWakeService {
  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private readonly stateRecorder: MachineStateRecorderService,
    // `sleepMode` est lu par l'ingestion pour taire une machine endormie.
    private readonly targets: IngestTargetCache,
    private readonly broadcaster: MachineUpdateBroadcaster,
  ) {}

  /** Notifie l'enregistreur de periodes. Jamais attendu, ne leve jamais. */
  private notify(machineId: string, sleeping: boolean): void {
    void this.stateRecorder.record(machineId, 'SLEEP', { active: sleeping }, 'sleep');
  }

  async setSleepMode(
    id: string,
    sleep: boolean,
    reason?: string,
    durationMinutes?: number,
    autoWake?: boolean,
    source?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    if (sleep) {
      const now = new Date();
      const duration = durationMinutes ?? 60; // default 1h
      const expectedEnd = duration > 0
        ? new Date(now.getTime() + duration * 60 * 1000)
        : null;
      // La machine entre en sommeil : une DECLARATION, donc immediate.
      // Le motif est lu par l'enregistreur sur `Machine.sleepReason`, qui
      // n'a pas encore ete ecrit a cet instant — d'ou l'ordre : on ecrit
      // d'abord, on enregistre apres, dans le `.then`.
      const updated = await this.prisma.machine.update({
        where: { id },
        data: {
          sleepMode: true,
          sleepReason: reason || 'Maintenance',
          sleepStartedAt: now,
          sleepStartedBy: userId || null,
          sleepStartedFrom: source || 'ADMIN_DASHBOARD',
          sleepDurationMinutes: duration,
          sleepExpectedEndAt: expectedEnd,
          sleepAutoWake: autoWake ?? true,
          // Reset wake state si nouveau sleep
          wakeMode: 'NONE',
          wakePendingSince: null,
          wakeMethod: null,
          wakeBy: null,
        },
      });
      await this.targets.invalidateAll();
      await this.broadcaster.broadcast(id);
      this.notify(id, true);
      return updated;
    } else {
      // Réveil simple (legacy : passe par /wake pour traçabilité complète)
      return this.wake(id, source || 'ADMIN_DASHBOARD', userId);
    }
  }

  // ============================================
  // WAKE — Réveil immédiat (à tout moment)
  // ============================================
  async wake(
    id: string,
    method: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    const now = new Date();
    // Reveil : la periode SLEEP se ferme. `wake()` DETRUIT `sleepReason`
    // et `sleepStartedAt` — c'est justement pour cela que la periode,
    // elle, conserve le motif et la duree.
    const updated = await this.prisma.machine.update({
      where: { id },
      data: {
        sleepMode: false,
        sleepReason: null,
        sleepStartedAt: null,
        sleepStartedBy: null,
        sleepStartedFrom: null,
        sleepDurationMinutes: 0,
        sleepExpectedEndAt: null,
        wakeMode: 'DONE',
        sleepWokeAt: now,
        wakeMethod: method,
        wakeBy: userId || null,
        wakePendingSince: null,
      },
    });
    await this.targets.invalidateAll();
    await this.broadcaster.broadcast(id);
    this.notify(id, false);
    return updated;
  }

  // ============================================
  // WAKE EXTEND — Snooze (+30min, +1h, etc.)
  // Sort de PENDING et relance le timer
  // ============================================
  async wakeExtend(id: string, additionalMinutes: number, userId?: string) {
    const machine = await this.prisma.machine.findUnique({ where: { id } });
    if (!machine || !machine.sleepMode) {
      throw new Error('Machine not in sleep mode');
    }
    const baseDate = machine.sleepExpectedEndAt && machine.sleepExpectedEndAt > new Date()
      ? machine.sleepExpectedEndAt
      : new Date();
    const newEnd = new Date(baseDate.getTime() + additionalMinutes * 60 * 1000);
    // Reveil : la periode SLEEP se ferme. `wake()` DETRUIT `sleepReason`
    // et `sleepStartedAt` — c'est justement pour cela que la periode,
    // elle, conserve le motif et la duree.
    const updated = await this.prisma.machine.update({
      where: { id },
      data: {
        sleepExpectedEndAt: newEnd,
        sleepDurationMinutes: machine.sleepDurationMinutes + additionalMinutes,
        // Sort de PENDING, retour à NONE pour que le cycle redémarre
        wakeMode: 'NONE',
        wakePendingSince: null,
        // Trace : qui a snoozé (réutilise wakeBy temporairement)
        wakeMethod: 'ADMIN_EXTEND',
        wakeBy: userId || null,
      },
    });
    await this.broadcaster.broadcast(id);
    this.notify(id, false);
    return updated;
  }

  // ============================================
  // SLEEP HISTORY — État courant + dernier wake
  // (Phase 2 : vraie historique nécessite table SleepLog)
  // ============================================
  async getSleepHistory(id: string) {
    const machine = await this.prisma.machine.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        sleepMode: true,
        sleepReason: true,
        sleepStartedAt: true,
        sleepStartedBy: true,
        sleepStartedFrom: true,
        sleepDurationMinutes: true,
        sleepExpectedEndAt: true,
        sleepAutoWake: true,
        sleepWokeAt: true,
        wakeMode: true,
        wakePendingSince: true,
        wakeMethod: true,
        wakeBy: true,
      },
    });
    if (!machine) return null;
    return {
      ...machine,
      currentState: machine.sleepMode
        ? (machine.wakeMode === 'PENDING' ? 'WAKE_PENDING' : 'SLEEPING')
        : (machine.wakeMode === 'DONE' ? 'RECENTLY_WOKEN' : 'ACTIVE'),
    };
  }
}
