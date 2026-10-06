import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';
import { QueueService } from '../queue/queue.service';

@Injectable()
export class WakeService {
  private readonly logger = new Logger(WakeService.name);
  // Toggle de sécurité — mettre à 'true' dans .env pour activer
  private readonly cronEnabled = process.env.WAKE_CRON_ENABLED === 'true';

  constructor(
    private prisma: PrismaService,
    private gateway: EventsGateway,
    private targets: IngestTargetCache,
    private readonly queue: QueueService,
  ) {
    if (!this.cronEnabled) {
      this.logger.warn('⚠️  WakeService cron is DISABLED. Set WAKE_CRON_ENABLED=true in .env to activate.');
    } else {
      this.logger.log('✅ WakeService cron is ACTIVE (60s interval).');
    }
  }

  /**
   * Les deux balayages du sommeil, chacun une fois par minute.
   *
   * AVEC BullMQ : travail periodique UNIQUE pour tout le cluster — un `@Cron`
   * tournerait sur chaque replica. SANS : le `@Cron` ci-dessous, gate par
   * `queue.enabled`, fait le travail sur ce seul processus, comme avant.
   */
  async onModuleInit() {
    await this.queue.schedule('wake-expired-sleeps', () => this.detectExpiredSleeps(), { every: 60_000 });
    await this.queue.schedule('wake-pending-timeouts', () => this.detectPendingTimeouts(), { every: 60_000 });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async onDetectExpiredSleepsTick() {
    if (this.queue.enabled) return;
    await this.detectExpiredSleeps();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async onDetectPendingTimeoutsTick() {
    if (this.queue.enabled) return;
    await this.detectPendingTimeouts();
  }

  // ============================================
  // CRON — Détection expiration sommeil → WAKE_PENDING
  // Toutes les 60 secondes
  // ============================================
  async detectExpiredSleeps() {
    if (!this.cronEnabled) return;

    const now = new Date();

    // Trouver les machines en sommeil dont la durée est dépassée
    // ET qui ne sont pas déjà en WAKE_PENDING
    const expired = await this.prisma.machine.findMany({
      where: {
        sleepMode: true,
        sleepExpectedEndAt: { lt: now, not: null },
        wakeMode: 'NONE',
      },
    });

    if (expired.length === 0) return;

    this.logger.log(`🔔 ${expired.length} machine(s) avec sommeil expiré, passage en WAKE_PENDING`);

    for (const machine of expired) {
      const updated = await this.prisma.machine.update({
        where: { id: machine.id },
        data: {
          wakeMode: 'PENDING',
          wakePendingSince: now,
        },
      });

      this.logger.log(`  → ${machine.name} : WAKE_PENDING activé (zone ${machine.zone})`);

      // Émettre l'événement WebSocket pour le dashboard admin
      this.gateway.emitWakePending(machine.companyId, {
        machineId: machine.id,
        machineName: machine.name,
        zone: machine.zone,
        sleepStartedAt: machine.sleepStartedAt,
        sleepExpectedEndAt: machine.sleepExpectedEndAt,
        sleepReason: machine.sleepReason,
        wakePendingSince: now,
      });

      // (Phase 2) Notifs Jetson + Mobile : à brancher dans 3.3.6 / 3.3.7
    }
  }

  // ============================================
  // CRON — Auto-wake après timeout (par défaut 15 min)
  // Toutes les 60 secondes
  // ============================================
  async detectPendingTimeouts() {
    if (!this.cronEnabled) return;

    // Timeout depuis Setting (defaut 15 min). Un reglage est desormais
    // identifie par (societe, cle) : ce cron tourne hors contexte tenant et
    // lit donc la valeur PLATEFORME (companyId null). Un reglage par societe
    // demanderait de resoudre la societe machine par machine — a faire quand
    // le besoin apparaitra, pas avant.
    const setting = await this.prisma.setting.findUnique({
      where: { companyId_key: { companyId: null as never, key: 'wake.pendingTimeoutMinutes' } },
    });
    const timeoutMin = setting ? parseInt(setting.value, 10) : 15;
    const cutoff = new Date(Date.now() - timeoutMin * 60 * 1000);

    // Trouver les machines en PENDING depuis plus de timeoutMin
    const stale = await this.prisma.machine.findMany({
      where: {
        wakeMode: 'PENDING',
        wakePendingSince: { lt: cutoff, not: null },
      },
    });

    if (stale.length === 0) return;

    this.logger.log(`⏰ ${stale.length} machine(s) en PENDING > ${timeoutMin}min, réveil auto forcé`);

    const now = new Date();
    for (const machine of stale) {
      await this.prisma.machine.update({
        where: { id: machine.id },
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
          wakeMethod: 'AUTO_TIMEOUT',
          wakeBy: null,
          wakePendingSince: null,
        },
      });
      await this.targets.invalidateAll();

      this.logger.warn(`  → ${machine.name} : RÉVEIL AUTO (personne n'a répondu en ${timeoutMin}min)`);

      this.gateway.emitWakeDone(machine.companyId, {
        machineId: machine.id,
        machineName: machine.name,
        zone: machine.zone,
        wakeMethod: 'AUTO_TIMEOUT',
        wokeAt: now,
      });

      // (Phase 2) Notif admin "Réveil auto sans réponse" : à brancher dans 3.3.5
    }
  }
}