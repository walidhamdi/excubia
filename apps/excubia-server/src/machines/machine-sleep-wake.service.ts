import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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
  constructor(private prisma: PrismaService) {}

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
      return this.prisma.machine.update({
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
    return this.prisma.machine.update({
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
    return this.prisma.machine.update({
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
