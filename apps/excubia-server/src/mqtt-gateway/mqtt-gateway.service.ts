import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as mqtt from 'mqtt';
import { PrismaService } from '../prisma/prisma.service';
import { EscalationService } from '../escalation/escalation.service';
import { EventsGateway } from './events.gateway';
@Injectable()
export class MqttGatewayService implements OnModuleInit, OnModuleDestroy {
  private ticketLock: Record<string, number> = {};
  private client: mqtt.MqttClient;

  constructor(
    private prisma: PrismaService,
    private escalation: EscalationService,
    private wsGateway: EventsGateway,
  ) {}

  async onModuleInit() {
    this.client = mqtt.connect('mqtt://localhost:1885');

    this.client.on('connect', () => {
      console.log('[MQTT] Connected to broker');
      // Écoute tous les messages Excubia
      this.client.subscribe('excubia/#', (err) => {
        if (!err) console.log('[MQTT] Subscribed to excubia/#');
      });
    });

    this.client.on('message', async (topic, message) => {
      try {
        const data = JSON.parse(message.toString());
        console.log(`[MQTT] ${topic} →`, data);
        await this.handleMessage(topic, data);
      } catch (e) {
        console.error('[MQTT] Parse error:', e.message);
      }
    });

    this.client.on('error', (err) => {
      console.error('[MQTT] Error:', err.message);
    });
  }

  async onModuleDestroy() {
    if (this.client) this.client.end();
  }

  // ============================================
  // ROUTEUR DE MESSAGES
  // ============================================

  private async handleMessage(topic: string, data: any) {
    const parts = topic.split('/');
    if (parts.length < 4 || parts[0] !== 'excubia') return;

    // ============================================
    // HEARTBEAT : excubia/jetsons/{machineId}/heartbeat
    // ============================================
    if (parts[1] === 'jetsons' && parts[3] === 'heartbeat') {
      await this.handleHeartbeat(parts[2], data);
      return;
    }

    // Format topic: excubia/machines/{machineId}/{sensorType}
    if (parts[1] !== 'machines') return;
    const machineIdentifier = parts[2];
    const messageType = parts[3];

    // Cherche la machine par nom ou ID
    const machine = await this.findMachine(machineIdentifier);
    if (!machine) {
      console.log(`[MQTT] Machine inconnue: ${machineIdentifier}`);
      return;
    }

    switch (messageType) {
      case 'current':
        await this.handleCurrentEvent(machine, data);
        break;
      case 'vibration':
        await this.handleVibrationEvent(machine, data);
        break;
      case 'tower':
        await this.handleTowerEvent(machine, data);
        break;
      case 'vision':
        await this.handleVisionEvent(machine, data);
        break;
      case 'fusion':
        await this.handleFusionEvent(machine, data);
        break;
      default:
        // Capteur custom — enregistre quand même
        await this.createEvent(machine.id, messageType.toUpperCase(), data);
    }
  }

  // ============================================
  // TROUVER LA MACHINE
  // ============================================

  private async findMachine(identifier: string) {
    // Cherche par ID exact
    let machine = await this.prisma.machine.findUnique({
      where: { id: identifier },
    });

    // Sinon cherche par nom (partiel)
    if (!machine) {
      machine = await this.prisma.machine.findFirst({
        where: { name: { contains: identifier, mode: 'insensitive' } },
      });
    }

    return machine;
  }

  // ============================================
  // HANDLERS PAR TYPE DE CAPTEUR
  // ============================================

  private async handleCurrentEvent(machine: any, data: any) {
    const state = this.classifyCurrentState(data.rms || data.value || 0);
    const event = await this.createEvent(machine.id, 'CURRENT', data, state);

    // Mise à jour statut machine
    await this.updateMachineStatus(machine.id, state);

    // Si surconsommation → créer ticket
    if (state === 'OVERCURRENT') {
      await this.createAutoTicket(machine, event, 'CRITICAL', `Surconsommation detectee: ${data.rms}A`);
    }
  }

  private async handleVibrationEvent(machine: any, data: any) {
    const anomalyScore = data.anomaly_score || 0;
    const state = anomalyScore > 0.8 ? 'ANOMALY' : anomalyScore > 0.5 ? 'WARNING' : 'NORMAL';
    const event = await this.createEvent(machine.id, 'VIBRATION', data, state);

    if (state === 'ANOMALY') {
      await this.createAutoTicket(machine, event, 'HIGH', `Vibration anormale detectee: score ${anomalyScore}`);
    }
  }

  private async handleTowerEvent(machine: any, data: any) {
    let state = 'UNKNOWN';
    if (data.red) state = 'RED';
    else if (data.orange) state = 'ORANGE';
    else if (data.green) state = 'GREEN';
    else state = 'OFF';

    const event = await this.createEvent(machine.id, 'TOWER', data, state);

    // Mise à jour statut machine
    const machineStatus = state === 'RED' ? 'ERROR' : state === 'GREEN' ? 'RUNNING' : state === 'ORANGE' ? 'IDLE' : 'OFF';
    await this.updateMachineStatus(machine.id, machineStatus);

    // Si rouge → créer ticket
    if (state === 'RED') {
      const errorCode = data.errorCode || data.error_code;
      const message = data.message || 'Tour lumineuse rouge - machine en erreur';

      // Vérifier si un ticket ouvert existe déjà pour cette machine
      const existingTicket = await this.prisma.ticket.findFirst({
        where: { machineId: machine.id, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } },
        orderBy: { createdAt: 'desc' },
      });

      if (existingTicket && errorCode) {
        // Mettre à jour le ticket existant avec le code erreur de la tour
        await this.prisma.ticket.update({
          where: { id: existingTicket.id },
          data: {
            errorCode,
            description: `${message} | ${existingTicket.description || ''}`,
          },
        });
        console.log(`[MQTT] Ticket ${existingTicket.id.substring(0, 8)} mis à jour avec errorCode #${errorCode}`);
      } else {
        await this.createAutoTicket(machine, event, 'HIGH', message, errorCode);
      }
    }
  }

  private async handleVisionEvent(machine: any, data: any) {
    const state = data.error_code ? 'ERROR' : data.state || 'NORMAL';
    const event = await this.createEvent(machine.id, 'VISION', data, state, data.priority);

    if (state === 'ERROR' || data.error_code) {
      await this.createAutoTicket(
        machine,
        event,
        data.priority >= 70 ? 'CRITICAL' : 'HIGH',
        `${data.error_text || 'Erreur detectee par vision'}`,
        data.error_code,
      );
    }
  }

  private async handleFusionEvent(machine: any, data: any) {
    // Événement de fusion des 4 capteurs (décision combinée du Jetson)
    const event = await this.createEvent(machine.id, 'VISION', data, data.state, data.priority);

    await this.updateMachineStatus(machine.id, data.state === 'ERROR' ? 'ERROR' : data.state === 'RUNNING' ? 'RUNNING' : 'IDLE');

    if (data.state === 'ERROR' && data.priority >= 40) {
      await this.createAutoTicket(
        machine,
        event,
        data.priority >= 70 ? 'CRITICAL' : data.priority >= 40 ? 'HIGH' : 'MEDIUM',
        data.description || 'Anomalie detectee par fusion capteurs',
        data.error_code,
      );
    }
  }

  // ============================================
  // UTILITAIRES
  // ============================================

  private classifyCurrentState(rms: number): string {
    if (rms < 0.1) return 'OFF';
    if (rms < 0.8) return 'STANDBY';
    if (rms < 5) return 'RUNNING';
    if (rms < 9) return 'PEAK';
    return 'OVERCURRENT';
  }

    private async createEvent(
    machineId: string,
    sensorType: string,
    data: any,
    state?: string,
    priority?: number,
  ) {
    const event = await this.prisma.event.create({
      data: {
        machineId,
        sensorType: sensorType as any,
        data,
        state: state || 'UNKNOWN',
        priority: priority || 0,
      },
      include: { machine: true },
    });

    // Émettre en temps réel via WebSocket
    this.wsGateway.emitNewEvent(event);

    return event;
  }

  private async updateMachineStatus(machineId: string, state: string) {
    const statusMap: Record<string, string> = {
      OFF: 'OFF',
      STANDBY: 'IDLE',
      RUNNING: 'RUNNING',
      PEAK: 'RUNNING',
      OVERCURRENT: 'ERROR',
      ERROR: 'ERROR',
      RED: 'ERROR',
      GREEN: 'RUNNING',
      ORANGE: 'IDLE',
    };

    const status = statusMap[state] || 'OFF';

    // Vérifier si c'est un arrêt planifié
    if (status === 'OFF' || status === 'IDLE') {
      const isPlanned = await this.escalation.isPlannedStop(machineId);
      if (isPlanned) {
        await this.prisma.machine.update({
          where: { id: machineId },
          data: { status: 'PLANNED_STOP' },
        });
        return;
      }
    }

    await this.prisma.machine.update({
      where: { id: machineId },
      data: { status: status as any },
    });
    // Émettre la mise à jour machine en temps réel
    const updatedMachine = await this.prisma.machine.findUnique({ where: { id: machineId } });
    if (updatedMachine) this.wsGateway.emitMachineUpdate(updatedMachine);
  }

  private async createAutoTicket(
    machine: any,
    event: any,
    priority: string,
    description: string,
    errorCode?: string,
  ) {
    // ============================================
    // SHADOW MODE - Apprentissage silencieux
    // ============================================
    if (machine.learningMode === 'SHADOW') {
      console.log(`[SHADOW] ${machine.name} en mode rodage — événement enregistré, PAS de ticket créé`);
      // Incrémenter le compteur d'événements observés
      await this.prisma.machine.update({
        where: { id: machine.id },
        data: { shadowEventsCount: { increment: 1 } },
      });
      return null;
    }

    // ============================================
    // SLEEP MODE - Maintenance lourde
    // ============================================
    if (machine.sleepMode === true) {
      console.log(`[SLEEP] ${machine.name} en sommeil (${machine.sleepReason || 'maintenance'}) — événement ignoré`);
      return null;
    }

    // Verrou immédiat — poser AVANT toute vérification async
    const now = Date.now();
    if (this.ticketLock[machine.id] && (now - this.ticketLock[machine.id]) < 30000) {
      console.log(`[MQTT] Verrou actif pour ${machine.name} (${Math.round((now - this.ticketLock[machine.id]) / 1000)}s), pas de doublon`);
      // Mettre à jour le ticket existant avec errorCode si fourni
      if (errorCode) {
        const recent = await this.prisma.ticket.findFirst({
          where: { machineId: machine.id },
          orderBy: { createdAt: 'desc' },
        });
        if (recent && !recent.errorCode) {
          await this.prisma.ticket.update({
            where: { id: recent.id },
            data: { errorCode, description: `${description} | ${recent.description || ''}` },
          });
          console.log(`[MQTT] Ticket ${recent.id.substring(0, 8)} mis à jour avec #${errorCode}`);
        }
      }
      return null;
    }
    // Poser le verrou IMMÉDIATEMENT
    this.ticketLock[machine.id] = now;

    const existingTicket = await this.prisma.ticket.findFirst({
      where: {
        machineId: machine.id,
        status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existingTicket) {
      console.log(`[MQTT] Ticket déjà ouvert pour ${machine.name}, pas de doublon`);
      if (errorCode && !existingTicket.errorCode) {
        await this.prisma.ticket.update({
          where: { id: existingTicket.id },
          data: { errorCode, description: `${description} | ${existingTicket.description || ''}` },
        });
      }
      return existingTicket;
    }

    // Chercher dans la base de connaissances
    let knowledgeHint = '';
    if (errorCode) {
      const knowledge = await this.prisma.knowledgeBase.findFirst({
        where: { errorCode },
      });
      if (knowledge) {
        knowledgeHint = ` | Solution connue: ${knowledge.solutions[0] || 'voir fiche'}`;
        // Incrémenter le compteur d'occurrences
        await this.prisma.knowledgeBase.update({
          where: { id: knowledge.id },
          data: { occurrences: { increment: 1 } },
        });
      }
    }

    // Récupérer les 30 derniers événements de cette machine (snapshot capteurs)
    const recentEvents = await this.prisma.event.findMany({
      where: { machineId: machine.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    const sensorSnapshot = {
      triggerTime: new Date().toISOString(),
      triggerType: event?.sensorType || 'TOWER',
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

    const ticket = await this.prisma.ticket.create({
      data: {
        machineId: machine.id,
        eventId: event.id,
        priority: priority as any,
        description: description + knowledgeHint,
        errorCode,
        sensorSnapshot,
      },
    });

    console.log(`[MQTT] Ticket AUTO créé: ${ticket.id} | ${machine.name} | ${priority} | ${description}`);
        this.wsGateway.emitNewTicket(ticket);
    // Déclencher l'escalade niveau 1
    await this.escalation.triggerEscalation(ticket.id, 1);

    return ticket;
  }
  // ============================================
  // HEARTBEAT - signal de vie du Jetson
  // ============================================
  private async handleHeartbeat(machineId: string, data: any) {
    try {
      // Vérifier que la machine existe
      const machine = await this.prisma.machine.findUnique({
        where: { id: machineId },
      });
      if (!machine) {
        console.log(`[HEARTBEAT] Machine inconnue: ${machineId}`);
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
    } catch (err: any) {
      console.log(`[HEARTBEAT] Erreur: ${err.message}`);
    }
  }
}