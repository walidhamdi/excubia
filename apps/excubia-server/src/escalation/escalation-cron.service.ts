import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { EscalationLadderService } from './escalation-ladder.service';
import { QueueService } from '../queue/queue.service';

/** Travail periodique BullMQ qui porte le passage d'escalade. */
export const ESCALATION_SWEEP_QUEUE = 'escalation-sweep';
const SWEEP_EVERY_MS = 30_000;

/**
 * Porte le passage toutes les 30 s. La progression elle-meme (niveaux,
 * tentatives, rappels, pauses) vit dans `EscalationLadderService`.
 */
@Injectable()
export class EscalationCronService implements OnModuleInit {
  private readonly logger = new Logger(EscalationCronService.name);

  constructor(
    private ladder: EscalationLadderService,
    private queue: QueueService,
  ) {}

  /**
   * AVEC BullMQ, le passage est un travail periodique de la file : UNE
   * execution par echeance pour tout le cluster. Un `@Cron` tourne sur chaque
   * replica — deux replicas, deux passages concurrents, et deux notifications
   * pour le meme niveau.
   */
  async onModuleInit() {
    await this.queue.schedule(ESCALATION_SWEEP_QUEUE, () => this.checkPendingTickets(), {
      every: SWEEP_EVERY_MS,
    });
  }

  /** SANS BullMQ seulement : le processus unique fait son propre passage. */
  @Cron('*/30 * * * * *')
  async onTick() {
    if (this.queue.enabled) return;
    await this.checkPendingTickets();
  }

  /** Fait avancer l'echelle de chaque ordre sans reponse. Voir `EscalationLadderService`. */
  async checkPendingTickets() {
    await this.ladder.sweep();
  }
}
