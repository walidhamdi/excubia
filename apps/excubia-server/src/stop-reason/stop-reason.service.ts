import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { PrismaService } from '../prisma/prisma.service';
import { ValidationRequestsService } from '../validation/validation-requests.service';
import { QueueService } from '../queue/queue.service';

/**
 * Demande au technicien POURQUOI la machine s'est arrêtée.
 *
 * ═══ CE SERVICE NE CONSTRUIT PRESQUE RIEN ═══
 *
 * Tout le reste existait déjà, et ne servait à rien faute de déclencheur :
 * l'enum `ValidationKind.STOP_REASON`, le vocabulaire des quatre réponses
 * (`BREAKDOWN` · `MAINTENANCE` · `SHIFT_END` · `OTHER`), le texte de la
 * question, la validation Joi, la file du mobile — dont le filtre porte un
 * `eventId: null` mis là exprès pour laisser passer ces demandes-ci — et
 * l'écran mobile qui affiche déjà les quatre boutons.
 *
 * Le seul appelant d'`open()` était la passerelle MQTT, en dur sur
 * `FAULT_REAL`. **Le mobile ne change pas d'une ligne.**
 */
@Injectable()
export class StopReasonService {
  private readonly logger = new Logger(StopReasonService.name);

  /**
   * Un arrêt plus court que cela ne vaut pas une question.
   *
   * Symétrique du TTL de 72 h des demandes : 72 h est le point au-delà duquel
   * le technicien ne se souvient plus, 10 minutes celui en deçà duquel il n'y
   * avait rien à retenir. Un changement d'outil n'est pas un arrêt de
   * production.
   */
  static readonly ASK_AFTER_MS = 10 * 60_000;

  /**
   * Coupe-circuit. Une machine mal réglée — un capteur qui oscille, un seuil
   * trop bas — pourrait enterrer la file du technicien sous des questions.
   * Quand il se déclenche, il le dit : le problème est la machine, pas la file.
   */
  static readonly MAX_QUESTIONS_PER_DAY = 6;

  constructor(
    private readonly prisma: PrismaService,
    private readonly validation: ValidationRequestsService,
    private readonly queue: QueueService,
  ) {}

  /**
   * Question sur les arrets inexpliques, une fois par minute.
   *
   * AVEC BullMQ : travail periodique UNIQUE pour tout le cluster — un `@Cron`
   * tournerait sur chaque replica. SANS : le `@Cron` ci-dessous, gate par
   * `queue.enabled`, fait le travail sur ce seul processus, comme avant.
   */
  async onModuleInit() {
    await this.queue.schedule('stop-reason-sweep', () => this.sweep(), { every: 60_000 });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async onSweepTick() {
    if (this.queue.enabled) return;
    await this.sweep();
  }

  async sweep(): Promise<void> {
    try {
      await this.askForUnexplainedStops();
      await this.closeAnsweredWindows();
    } catch (error) {
      this.logger.error(`balayage des motifs d'arrêt ignoré : ${String(error)}`);
    }
  }

  /**
   * Pose la question sur les arrêts inexpliqués qui durent.
   *
   * ── LES EXCLUSIONS, ET LEUR RAISON ──
   *
   * `TELEMETRY_LOSS` — demander « pourquoi la machine s'est-elle arrêtée ? »
   *   quand c'est le boîtier qui s'est tu, c'est la mauvaise question à la
   *   mauvaise personne. Et ranger la réponse parmi les motifs d'arrêt
   *   confondrait exactement ce qu'on a séparé.
   *
   * `ERROR` — cette période a déjà produit un ordre de réparation ET une
   *   question `FAULT_REAL`. Une seconde question, c'est deux étiquettes de
   *   qualités différentes sur un seul fait — le raisonnement que la file du
   *   technicien applique déjà dans son propre filtre.
   *
   * `PLANNED_STOP` et `SLEEP` — le motif est déjà connu, il a été déclaré.
   *
   * Ne restent donc que les `IDLE` : les arrêts que personne n'a expliqués.
   */
  private async askForUnexplainedStops(): Promise<void> {
    const threshold = new Date(Date.now() - StopReasonService.ASK_AFTER_MS);

    const candidates = await this.prisma.machineStateSpan.findMany({
      where: {
        endedAt: null,
        category: 'IDLE',
        reasonSource: null,
        validationRequestId: null,
        startedAt: { lt: threshold },
      },
      select: {
        id: true,
        machineId: true,
        companyId: true,
        category: true,
        startedAt: true,
        machine: { select: { learningMode: true, sleepMode: true, name: true } },
      },
    });

    for (const span of candidates) {
      // Mêmes verrous que la création d'un ordre automatique : une machine en
      // rodage observe sans déranger, une machine en sommeil est une machine
      // dont on sait déjà qu'elle ne produit pas.
      if (span.machine.learningMode === 'SHADOW' || span.machine.sleepMode) continue;

      // UNE SEULE QUESTION OUVERTE PAR MACHINE.
      //
      // L'index partiel `ValidationRequest_open_episode_key` porte sur
      // `(machineId, metric)` et le garantit déjà côté base — mais il le
      // garantit en RENDANT LA DEMANDE EXISTANTE, qui décrit l'arrêt
      // PRÉCÉDENT. Lier cette période-ci à cette demande-là attacherait une
      // réponse à la mauvaise fenêtre, ce qui empoisonnerait le jeu
      // d'apprentissage en silence. On préfère ne pas demander.
      const pending = await this.prisma.validationRequest.count({
        where: {
          machineId: span.machineId,
          metric: 'MACHINE_STATE',
          status: 'PENDING',
          windowEnd: null,
        },
      });
      if (pending > 0) continue;

      const since = new Date(Date.now() - 86_400_000);
      const asked = await this.prisma.validationRequest.count({
        where: { machineId: span.machineId, metric: 'MACHINE_STATE', createdAt: { gte: since } },
      });
      if (asked >= StopReasonService.MAX_QUESTIONS_PER_DAY) {
        this.logger.warn(
          `[MOTIF D'ARRET] ${span.machine.name} a atteint ${asked} questions en 24 h — ` +
            `plus aucune ne sera posee. Une machine qui s'arrete six fois par jour sans ` +
            `motif declare releve d'un arret planifie a saisir, pas d'une question de plus.`,
        );
        continue;
      }

      const request = await this.validation.open({
        kind: 'STOP_REASON',
        machineId: span.machineId,
        companyId: span.companyId,
        // `MACHINE_STATE` : une metrique a elle seule, et c'est ce qui rend la
        // collision avec une question de panne STRUCTURELLEMENT impossible sur
        // l'index partiel — sans toucher a cet index, donc sans affaiblir la
        // garantie qui protege les etiquettes FAULT_REAL.
        metric: 'MACHINE_STATE',
        detectedEventType: span.category,
        // La fenetre commence au DEBUT DE L'ARRET, pas maintenant. Une reponse
        // portant sur « il y a dix minutes » attachee a un horodatage
        // « maintenant » est une etiquette pire que pas d'etiquette.
        windowStart: span.startedAt,
        eventId: null,
      });
      if (request === null || request === undefined) continue;

      await this.prisma.machineStateSpan.update({
        where: { id: span.id },
        data: { validationRequestId: (request as { id: string }).id },
      });
      this.logger.log(
        `[MOTIF D'ARRET] question posee sur ${span.machine.name}, arret ouvert depuis ` +
          `${Math.round((Date.now() - span.startedAt.getTime()) / 60_000)} min`,
      );
    }
  }

  /**
   * Referme la fenêtre des questions dont l'arrêt a pris fin.
   *
   * Deux effets, tous deux nécessaires. La fenêtre enregistre la DURÉE RÉELLE
   * de l'arrêt sur lequel porte la réponse — écriture unique, imposée par le
   * déclencheur d'immuabilité. Et elle libère l'index partiel, donc l'arrêt
   * suivant pourra à son tour faire l'objet d'une question. C'est ce qui fait
   * tenir la règle « une question par arrêt ».
   *
   * Fait ici et non dans l'enregistreur : celui-ci n'a alors aucune raison de
   * connaître le module de validation, et ce balayage est idempotent.
   */
  private async closeAnsweredWindows(): Promise<void> {
    const closed = await this.prisma.machineStateSpan.findMany({
      where: { endedAt: { not: null }, validationRequestId: { not: null } },
      select: { machineId: true, endedAt: true, validationRequestId: true },
      orderBy: { endedAt: 'desc' },
      take: 200,
    });

    for (const span of closed) {
      const stillOpen = await this.prisma.validationRequest.count({
        where: { id: span.validationRequestId!, windowEnd: null },
      });
      if (stillOpen === 0) continue;
      await this.validation.closeWindow(span.machineId, 'MACHINE_STATE', span.endedAt!);
    }
  }
}
