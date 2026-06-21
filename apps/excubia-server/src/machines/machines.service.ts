import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MachineHeartbeatService } from './machine-heartbeat.service';
import { MachineLearningService } from './machine-learning.service';
import { MachineSleepWakeService } from './machine-sleep-wake.service';

/**
 * Façade exposing the machine CRUD + register surface, plus thin delegating
 * wrappers for heartbeat / learning / sleep-wake so the existing controller
 * imports (and any external consumers) keep working unchanged. The actual
 * implementations live in MachineHeartbeatService, MachineLearningService and
 * MachineSleepWakeService.
 *
 * Behavior preserved 100% — every public method's signature and return type
 * matches the pre-cleanup MachinesService verbatim.
 */
@Injectable()
export class MachinesService {
  constructor(
    private prisma: PrismaService,
    private heartbeat: MachineHeartbeatService,
    private learning: MachineLearningService,
    private sleepWake: MachineSleepWakeService,
  ) {}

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

  // ============================================
  // Delegating wrappers — preserve public API
  // ============================================

  getHeartbeat(machineId: string) {
    return this.heartbeat.getHeartbeat(machineId);
  }

  getAllHeartbeats() {
    return this.heartbeat.getAllHeartbeats();
  }

  setLearningMode(id: string, mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE', durationDays?: number) {
    return this.learning.setLearningMode(id, mode, durationDays);
  }

  getLearningStatus(id: string) {
    return this.learning.getLearningStatus(id);
  }

  setSleepMode(
    id: string,
    sleep: boolean,
    reason?: string,
    durationMinutes?: number,
    autoWake?: boolean,
    source?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    return this.sleepWake.setSleepMode(id, sleep, reason, durationMinutes, autoWake, source, userId);
  }

  wake(
    id: string,
    method: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE',
    userId?: string,
  ) {
    return this.sleepWake.wake(id, method, userId);
  }

  wakeExtend(id: string, additionalMinutes: number, userId?: string) {
    return this.sleepWake.wakeExtend(id, additionalMinutes, userId);
  }

  getSleepHistory(id: string) {
    return this.sleepWake.getSleepHistory(id);
  }
}
