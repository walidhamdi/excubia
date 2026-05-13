import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MachinesService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.machine.findMany({
      include: { tickets: true, events: true },
    });
  }

  async findOne(id: string) {
    return this.prisma.machine.findUnique({
      where: { id },
      include: { tickets: true, events: true },
    });
  }

  async create(data: {
    name: string;
    type: string;
    brand: string;
    zone: string;
    line?: string;
  }) {
    return this.prisma.machine.create({ data });
  }

  async update(id: string, data: any) {
    return this.prisma.machine.update({
      where: { id },
      data,
    });
  }

  async delete(id: string) {
    return this.prisma.machine.delete({ where: { id } });
  }
  async register(data: {
    name: string;
    type: string;
    brand: string;
    zone: string;
    line?: string;
    jetsonIp: string;
    sensors: string[];
  }) {
    // Vérifier si un Jetson avec cette IP existe déjà
    const existing = await this.prisma.machine.findFirst({
      where: { config: { path: ['jetsonIp'], equals: data.jetsonIp } },
    });

    if (existing) {
      // Mettre à jour la config
      return this.prisma.machine.update({
        where: { id: existing.id },
        data: {
          name: data.name,
          type: data.type,
          brand: data.brand,
          zone: data.zone,
          line: data.line,
          config: { jetsonIp: data.jetsonIp, sensors: data.sensors, registeredAt: new Date().toISOString() },
          status: 'IDLE',
        },
      });
    }

    return this.prisma.machine.create({
      data: {
        name: data.name,
        type: data.type,
        brand: data.brand,
        zone: data.zone,
        line: data.line,
        config: { jetsonIp: data.jetsonIp, sensors: data.sensors, registeredAt: new Date().toISOString() },
        status: 'IDLE',
      },
    });
  }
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
    return this.prisma.machine.update({ where: { id }, data });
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