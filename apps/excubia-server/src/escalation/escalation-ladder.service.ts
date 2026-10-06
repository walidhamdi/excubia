import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Machine, RepairOrder } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth-user';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { EscalationService } from './escalation.service';
import { EscalationDeliveryService } from './escalation-delivery.service';
import { PlannedStopsService } from './planned-stops.service';
import { matchRule, type RuleWithLevels } from './rule-matching';
import {
  nextStep,
  orderLevels,
  type LadderLevel,
  type StepOptions,
} from './escalation-engine';

/** Ordres dont l'echelle tourne : personne ne s'en est encore saisi. */
const ACTIVE_STATUSES = ['OPEN', 'REOPENED'] as const;
/** Une relance par minute au plus : deux controleurs qui appuient ensemble ne font pas sonner deux fois. */
const RELAUNCH_COOLDOWN_MS = 60_000;

type Ticket = RepairOrder & { machine: Machine };

/**
 * L'echelle d'escalade d'un ordre : qui est alerte, quand, combien de fois.
 *
 * Techniciens (niveau 1) → sans reponse apres leur delai → controleur
 * (niveau 2), realerte `maxAttempts` fois, les techniciens relances a chaque
 * fois → directeur (niveau 3) → echelle epuisee.
 *
 * Le moteur de progression est pur (`escalation-engine.ts`) ; ce service
 * l'applique a la base : etat de l'ordre, traces, livraison, temps reel.
 *
 * Client Prisma BRUT : le passage tourne hors requete, sans contexte tenant.
 * Les methodes appelees par un utilisateur verifient la societe elles-memes.
 */
@Injectable()
export class EscalationLadderService {
  private readonly logger = new Logger(EscalationLadderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly escalation: EscalationService,
    private readonly delivery: EscalationDeliveryService,
    private readonly plannedStops: PlannedStopsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  // ==========================================================================
  // Demarrage et progression
  // ==========================================================================

  /**
   * Demarre (ou redemarre, pour un ordre rouvert) l'echelle : alerte le
   * niveau 1 tout de suite. Appele a la creation de l'ordre, par MQTT comme a
   * la main — la creation manuelle attendait jusqu'ici le passage du cron.
   */
  async start(ticketId: string, rule?: RuleWithLevels | null) {
    await this.prisma.repairOrder.update({
      where: { id: ticketId },
      data: {
        escalationLevel: null,
        escalationAttempt: 0,
        escalationNextAt: null,
        escalationPausedAt: null,
        escalationAckById: null,
        escalationAckAt: null,
        escalationExhaustedAt: null,
      },
    });
    return this.advance(ticketId, { rule, force: true });
  }

  /**
   * Passage periodique (toutes les 30 s, voir `EscalationCronService`).
   *
   * Lit TOUS les ordres dont l'echelle tourne, pas seulement ceux dont
   * l'echeance est passee : une pause (arret planifie, veille) doit geler
   * l'horloge des qu'elle commence, pas a l'echeance suivante.
   */
  async sweep(now = new Date()) {
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        status: { in: [...ACTIVE_STATUSES] },
        escalationAckAt: null,
        escalationExhaustedAt: null,
      },
      include: { machine: true },
    });
    const rules = this.rulesCache();

    for (const ticket of tickets) {
      try {
        await this.sweepOne(ticket, now, rules);
      } catch (err) {
        // Un ordre en echec ne doit pas bloquer l'escalade des autres.
        this.logger.error(
          `Escalade ${ticket.id.slice(0, 8)} : ${(err as Error).message}`,
        );
      }
    }
  }

  private async sweepOne(
    ticket: Ticket,
    now: Date,
    rules: ReturnType<typeof this.rulesCache>,
  ) {
    if (!ticket.machine) return;

    // ── Pause : l'horloge est gelee pendant un arret planifie ou une veille.
    const paused =
      ticket.machine.sleepMode ||
      (await this.plannedStops.isPlannedStop(ticket.machineId));
    if (paused) {
      if (!ticket.escalationPausedAt) {
        await this.prisma.repairOrder.update({
          where: { id: ticket.id },
          data: { escalationPausedAt: now },
        });
        await this.event(ticket.id, 'PAUSED', null, ticket.escalationLevel);
        this.emit(ticket, { paused: true });
      }
      return;
    }
    if (ticket.escalationPausedAt) {
      const shift = now.getTime() - ticket.escalationPausedAt.getTime();
      const nextAt = ticket.escalationNextAt
        ? new Date(ticket.escalationNextAt.getTime() + shift)
        : null;
      await this.prisma.repairOrder.update({
        where: { id: ticket.id },
        data: { escalationPausedAt: null, escalationNextAt: nextAt },
      });
      await this.event(ticket.id, 'RESUMED', null, ticket.escalationLevel);
      ticket.escalationPausedAt = null;
      ticket.escalationNextAt = nextAt;
      this.emit(ticket, { paused: false });
    }

    const rule = matchRule(
      await rules(ticket.machine.companyId),
      ticket.machine,
      ticket.priority,
    );
    if (!rule) return;

    if (
      ticket.escalationLevel === null &&
      (await this.adoptLegacy(ticket, rule, now))
    )
      return;
    if (
      ticket.escalationLevel !== null &&
      ticket.escalationNextAt &&
      ticket.escalationNextAt > now
    ) {
      return;
    }
    await this.advance(ticket.id, { rule, now });
  }

  /**
   * Un ordre ouvert AVANT l'echelle sequentielle : il a des alertes mais pas
   * d'etat. On le reprend la ou il en etait (son plus haut niveau alerte),
   * SANS realerter — le relancer d'un coup au niveau 1 reveillerait tout le
   * monde au deploiement.
   */
  private async adoptLegacy(ticket: Ticket, rule: RuleWithLevels, now: Date) {
    const sent = await this.prisma.escalationNotification.findMany({
      where: { ticketId: ticket.id, sentAt: { gte: runStart(ticket) } },
      select: { levelId: true, sentAt: true },
      orderBy: { sentAt: 'desc' },
    });
    if (sent.length === 0) return false;

    const levels = ladderOf(rule);
    const notified = new Set(sent.map((n) => n.levelId));
    const index = Math.max(
      1,
      ...levels.map((l, i) => (notified.has(l.id) ? i + 1 : 0)),
    );
    const delay = levels[index - 1]?.delayMinutes ?? 0;
    await this.prisma.repairOrder.update({
      where: { id: ticket.id },
      data: {
        escalationLevel: index,
        escalationAttempt: 1,
        escalationNextAt: new Date(
          Math.max(now.getTime(), sent[0].sentAt.getTime() + delay * 60_000),
        ),
      },
    });
    return true;
  }

  /**
   * Applique UN pas de l'echelle a un ordre.
   *
   * L'ecriture de l'etat est GARDEE par l'etat lu (`updateMany` sur niveau et
   * tentative) : deux replicas, ou un refus et le passage en meme temps, ne
   * peuvent pas envoyer deux fois la meme alerte — le second ne trouve plus
   * la ligne dans l'etat attendu et s'arrete.
   */
  private async advance(
    ticketId: string,
    opts: { rule?: RuleWithLevels | null; now?: Date } & Pick<
      StepOptions,
      'force' | 'skipToNextLevel'
    >,
  ) {
    const now = opts.now ?? new Date();
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });
    if (!ticket?.machine || !isRunning(ticket)) return null;

    const rule =
      opts.rule ??
      matchRule(
        await this.escalation.activeRules(ticket.machine.companyId),
        ticket.machine,
        ticket.priority,
      );
    if (!rule) return null;

    const levels = ladderOf(rule);
    const step = nextStep(
      {
        levelIndex: ticket.escalationLevel,
        attempt: ticket.escalationAttempt,
        nextAt: ticket.escalationNextAt,
      },
      levels,
      now,
      {
        force: opts.force,
        skipToNextLevel: opts.skipToNextLevel,
        declinedUserIds: await this.declinedUsers(ticket),
      },
    );
    if (step.action === 'wait') return null;

    const guard = {
      id: ticket.id,
      status: { in: [...ACTIVE_STATUSES] },
      escalationLevel: ticket.escalationLevel,
      escalationAttempt: ticket.escalationAttempt,
      escalationAckAt: null,
      escalationExhaustedAt: null,
    };

    if (step.action === 'none' || step.action === 'exhaust') {
      const { count } = await this.prisma.repairOrder.updateMany({
        where: guard,
        data: { escalationExhaustedAt: now, escalationNextAt: null },
      });
      if (count === 0) return null;
      if (step.action === 'exhaust') {
        await this.event(ticket.id, 'EXHAUSTED', null, step.levelIndex);
        this.logger.warn(
          `[ESCALADE] ${ticket.machine.name} · ordre ${ticket.id.slice(0, 8)} : echelle EPUISEE, personne n'a repondu`,
        );
      }
      this.emit(ticket, { exhausted: true });
      return step;
    }

    const { count } = await this.prisma.repairOrder.updateMany({
      where: guard,
      data: {
        escalationLevel: step.levelIndex,
        escalationAttempt: step.attempt,
        escalationNextAt: step.nextAt,
      },
    });
    if (count === 0) return null;

    const minutes = minutesSince(runStart(ticket), now);
    const machine = ticket.machine.name;
    const max = Math.max(1, step.level.maxAttempts);
    const data = {
      level: step.levelIndex,
      attempt: step.attempt,
      levelName: step.level.name,
    };

    await this.record(
      ticket.id,
      step.level,
      step.alertUserIds,
      step.attempt,
      'ALERT',
    );
    await this.delivery.deliver(
      {
        ticketId: ticket.id,
        label: `Niveau ${step.levelIndex} (${step.attempt}/${max}) · ${machine}`,
        userIds: step.alertUserIds,
        ...alertMessage(
          step.levelIndex,
          step.attempt,
          max,
          step.level.name,
          machine,
          minutes,
          ticket.description,
        ),
        data: { ...data, kind: 'ALERT' },
      },
      `${step.level.id}__${step.attempt}__alert__${now.getTime()}`,
    );

    for (const reminder of step.reminders) {
      await this.record(
        ticket.id,
        reminder.level,
        reminder.userIds,
        step.attempt,
        'REMINDER',
      );
      await this.delivery.deliver(
        {
          ticketId: ticket.id,
          label: `Rappel niveau ${reminder.level.level} · ${machine}`,
          userIds: reminder.userIds,
          title: `Toujours sans réponse — ${machine}`,
          body: `Alerte transmise à ${step.level.name} (${minutes} min sans prise en charge). Prenez-la en charge si vous pouvez.`,
          data: { ...data, kind: 'REMINDER' },
        },
        `${reminder.level.id}__${step.levelIndex}.${step.attempt}__reminder__${now.getTime()}`,
      );
    }

    this.logger.log(
      `[ESCALADE] ${machine} · ordre ${ticket.id.slice(0, 8)} → niveau ${step.levelIndex} alerte ${step.attempt}/${max} (${minutes} min)`,
    );
    this.emit(ticket, data);
    return step;
  }

  // ==========================================================================
  // Reponses : refus du technicien, « je m'en occupe », relance
  // ==========================================================================

  /**
   * « Je ne peux pas intervenir » — un technicien du niveau 1.
   *
   * Il n'est plus realerte ni relance. Quand TOUS les techniciens du niveau 1
   * ont refuse, l'echelle passe au niveau suivant tout de suite : attendre la
   * fin du delai ne servirait qu'a perdre ce temps-la.
   */
  async decline(ticketId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    if (!isRunning(ticket)) {
      throw new ConflictException(
        "Cette intervention n'attend plus de réponse.",
      );
    }
    const levels = await this.levelsFor(ticket);
    const first = levels[0];
    if (!first?.userIds.includes(user.id)) {
      throw new ForbiddenException(
        "Vous n'êtes pas d'astreinte sur cette machine.",
      );
    }

    const declined = await this.declinedUsers(ticket);
    if (!declined.has(user.id)) {
      await this.event(ticket.id, 'DECLINED', user.id, 1);
      await this.markResponded(ticket.id, user.id);
      declined.add(user.id);
    }

    const everyone = first.userIds.every((u) => declined.has(u));
    if (everyone && (ticket.escalationLevel ?? 1) === 1) {
      await this.advance(ticket.id, { force: true, skipToNextLevel: true });
    } else {
      this.emit(ticket, { declinedBy: user.id });
    }
    return this.status(ticket.id, user);
  }

  /**
   * « Je m'en occupe » — un controleur ou un directeur deja alerte.
   *
   * L'echelle cesse de monter : il a pris la main (appel d'un technicien,
   * deplacement). L'ordre reste ouvert — c'est toujours un technicien qui
   * l'acceptera et le resoudra.
   */
  async acknowledge(ticketId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    await this.assertSupervisor(ticket, user);
    if (!ticket.escalationAckAt) {
      const { count } = await this.prisma.repairOrder.updateMany({
        where: { id: ticket.id, escalationAckAt: null },
        data: {
          escalationAckById: user.id,
          escalationAckAt: new Date(),
          escalationNextAt: null,
        },
      });
      if (count > 0) {
        await this.event(
          ticket.id,
          'ACKNOWLEDGED',
          user.id,
          ticket.escalationLevel,
        );
        await this.markResponded(ticket.id, user.id);
        this.logger.log(
          `[ESCALADE] Ordre ${ticket.id.slice(0, 8)} pris en main par ${user.id.slice(0, 8)}`,
        );
        this.emit(ticket, { acknowledgedBy: user.id });
      }
    }
    return this.status(ticket.id, user);
  }

  /** « Relancer les techniciens » — realerte le niveau 1 maintenant. */
  async relaunch(ticketId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    await this.assertSupervisor(ticket, user);
    if (
      !ACTIVE_STATUSES.includes(
        ticket.status as (typeof ACTIVE_STATUSES)[number],
      )
    ) {
      throw new ConflictException(
        'Un technicien a déjà pris cette intervention en charge.',
      );
    }

    const last = await this.prisma.escalationEvent.findFirst({
      where: { ticketId: ticket.id, type: 'RELAUNCHED' },
      orderBy: { createdAt: 'desc' },
    });
    if (last && Date.now() - last.createdAt.getTime() < RELAUNCH_COOLDOWN_MS) {
      throw new ConflictException(
        'Les techniciens viennent d’être relancés. Réessayez dans une minute.',
      );
    }

    const first = (await this.levelsFor(ticket))[0];
    const declined = await this.declinedUsers(ticket);
    const userIds = (first?.userIds ?? []).filter((u) => !declined.has(u));
    if (!first || userIds.length === 0) {
      throw new ConflictException(
        'Aucun technicien à relancer : tous ont refusé ou aucun n’est configuré.',
      );
    }

    const by = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true },
    });
    const minutes = minutesSince(runStart(ticket), new Date());
    await this.event(ticket.id, 'RELAUNCHED', user.id, 1);
    await this.record(
      ticket.id,
      first,
      userIds,
      ticket.escalationAttempt || 1,
      'RELAUNCH',
    );
    await this.delivery.deliver(
      {
        ticketId: ticket.id,
        label: `Relance niveau 1 · ${ticket.machine.name}`,
        userIds,
        title: `Relance — ${ticket.machine.name}`,
        body: `${by?.name ?? 'Votre responsable'} demande une prise en charge : sans réponse depuis ${minutes} min.`,
        data: { level: 1, kind: 'RELAUNCH' },
      },
      `relaunch__${Date.now()}`,
    );
    this.emit(ticket, { relaunchedBy: user.id });
    return this.status(ticket.id, user);
  }

  // ==========================================================================
  // Lecture : etat d'un ordre, alertes escaladees vers moi
  // ==========================================================================

  /** Etat de l'escalade d'un ordre et son historique complet. */
  async status(ticketId: string, user: AuthUser) {
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: {
        machine: true,
        escalationAckBy: { select: { id: true, name: true } },
        acceptedBy: { select: { id: true, name: true } },
      },
    });
    if (!ticket?.machine || !sameCompany(ticket, user)) {
      throw new NotFoundException("Cet ordre n'existe pas.");
    }

    const levels = await this.levelsFor(ticket);
    const declined = await this.declinedUsers(ticket);
    const [notifications, events] = await Promise.all([
      this.prisma.escalationNotification.findMany({
        where: { ticketId },
        include: { user: { select: { id: true, name: true } }, level: true },
        orderBy: { sentAt: 'asc' },
      }),
      this.prisma.escalationEvent.findMany({
        where: { ticketId },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const names = await this.userNames(levels.flatMap((l) => l.userIds));
    const indexOf = new Map(levels.map((l, i) => [l.id, i + 1]));
    const current = ticket.escalationLevel
      ? levels[Math.min(ticket.escalationLevel, levels.length) - 1]
      : null;
    const myLevel = Math.max(
      0,
      ...levels.map((l, i) => (l.userIds.includes(user.id) ? i + 1 : 0)),
    );
    const running = isRunning(ticket);
    const now = new Date();

    return {
      repairOrderId: ticket.id,
      status: ticket.status,
      priority: ticket.priority,
      description: ticket.description,
      machine: {
        id: ticket.machine.id,
        name: ticket.machine.name,
        zone: ticket.machine.zone,
      },
      startedAt: runStart(ticket),
      minutesWithoutResponse: ACTIVE_STATUSES.includes(ticket.status as never)
        ? minutesSince(runStart(ticket), now)
        : null,
      currentLevel: ticket.escalationLevel,
      currentLevelName: current?.name ?? null,
      attempt: ticket.escalationAttempt,
      maxAttempts: current ? Math.max(1, current.maxAttempts) : null,
      nextAt: running ? ticket.escalationNextAt : null,
      pausedAt: ticket.escalationPausedAt,
      acknowledgedAt: ticket.escalationAckAt,
      acknowledgedBy: ticket.escalationAckBy,
      exhaustedAt: ticket.escalationExhaustedAt,
      acceptedAt: ticket.acceptedAt,
      acceptedBy: ticket.acceptedBy,
      myLevel,
      canDecline: running && myLevel === 1 && !declined.has(user.id),
      canAcknowledge:
        ACTIVE_STATUSES.includes(ticket.status as never) &&
        !ticket.escalationAckAt &&
        myLevel >= 2,
      canRelaunch:
        ACTIVE_STATUSES.includes(ticket.status as never) && myLevel >= 2,
      levels: levels.map((l, i) => ({
        index: i + 1,
        name: l.name,
        delayMinutes: l.delayMinutes,
        maxAttempts: Math.max(1, l.maxAttempts),
        users: l.userIds.map((id) => ({
          id,
          name: names.get(id) ?? '—',
          declined: declined.has(id),
        })),
      })),
      timeline: buildTimeline(notifications, events, indexOf),
    };
  }

  /**
   * Les ordres escalades vers MOI : ceux dont l'echelle a atteint un niveau
   * (au-dela du premier) ou je figure. C'est la liste du controleur.
   */
  /**
   * Les alertes envoyees a CE compte et restees sans reponse, sur un ordre
   * dont l'echelle tourne encore — une par ordre, au pas courant.
   *
   * Le telephone sans services Google ne recoit l'alerte que par le socket ;
   * si le systeme l'a gele a ce moment-la, l'alerte est perdue. Il relit ceci
   * a chaque reconnexion et refait sonner ce qu'il a manque.
   */
  async pendingAlerts(user: AuthUser) {
    const rows = await this.prisma.escalationNotification.findMany({
      where: {
        userId: user.id,
        responded: false,
        ticket: {
          status: { in: [...ACTIVE_STATUSES] },
          escalationAckAt: null,
          escalationExhaustedAt: null,
        },
      },
      distinct: ['ticketId'],
      select: {
        ticketId: true,
        ticket: { select: { escalationLevel: true, escalationAttempt: true } },
      },
    });
    return rows.map((r) => ({
      repairOrderId: r.ticketId,
      level: r.ticket.escalationLevel,
      attempt: r.ticket.escalationAttempt,
    }));
  }

  async mine(user: AuthUser) {
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        status: { in: [...ACTIVE_STATUSES] },
        escalationLevel: { gte: 2 },
        ...(user.role === 'SUPER_ADMIN'
          ? {}
          : { machine: { companyId: user.companyId ?? '' } }),
      },
      include: {
        machine: true,
        escalationAckBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const rules = this.rulesCache();
    const now = new Date();
    const out: Record<string, unknown>[] = [];
    for (const t of tickets) {
      const rule = matchRule(
        await rules(t.machine.companyId),
        t.machine,
        t.priority,
      );
      if (!rule) continue;
      const levels = ladderOf(rule);
      const reached = levels.slice(1, t.escalationLevel ?? 0);
      if (!reached.some((l) => l.userIds.includes(user.id))) continue;
      const current =
        levels[Math.min(t.escalationLevel ?? 1, levels.length) - 1];
      out.push({
        repairOrderId: t.id,
        machine: {
          id: t.machine.id,
          name: t.machine.name,
          zone: t.machine.zone,
        },
        description: t.description,
        priority: t.priority,
        createdAt: t.createdAt,
        currentLevel: t.escalationLevel,
        currentLevelName: current?.name ?? null,
        attempt: t.escalationAttempt,
        maxAttempts: Math.max(1, current?.maxAttempts ?? 1),
        minutesWithoutResponse: minutesSince(runStart(t), now),
        acknowledgedAt: t.escalationAckAt,
        acknowledgedBy: t.escalationAckBy,
        exhaustedAt: t.escalationExhaustedAt,
      });
    }
    return out;
  }

  // ==========================================================================
  // Outils
  // ==========================================================================

  private async visibleTicket(
    ticketId: string,
    user: AuthUser,
  ): Promise<Ticket> {
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });
    if (!ticket?.machine || !sameCompany(ticket, user)) {
      throw new NotFoundException("Cet ordre n'existe pas.");
    }
    return ticket;
  }

  /**
   * « Je m'en occupe » et « Relancer » : reserves aux niveaux AU-DESSUS des
   * techniciens sur l'echelle de cette machine. Pas de passe-droit par
   * permission : `escalation:manage` est dans le socle de tous les roles.
   */
  private async assertSupervisor(ticket: Ticket, user: AuthUser) {
    const levels = await this.levelsFor(ticket);
    if (levels.slice(1).some((l) => l.userIds.includes(user.id))) return;
    throw new ForbiddenException(
      "Cette action est réservée aux responsables de l'escalade de cette machine.",
    );
  }

  private async levelsFor(ticket: Ticket): Promise<LadderLevel[]> {
    const rule = matchRule(
      await this.escalation.activeRules(ticket.machine.companyId),
      ticket.machine,
      ticket.priority,
    );
    return rule ? ladderOf(rule) : [];
  }

  private async declinedUsers(ticket: RepairOrder): Promise<Set<string>> {
    const rows = await this.prisma.escalationEvent.findMany({
      where: {
        ticketId: ticket.id,
        type: 'DECLINED',
        createdAt: { gte: runStart(ticket) },
      },
      select: { userId: true },
    });
    return new Set(rows.map((r) => r.userId).filter((u): u is string => !!u));
  }

  private async record(
    ticketId: string,
    level: LadderLevel,
    userIds: string[],
    attempt: number,
    kind: 'ALERT' | 'REMINDER' | 'RELAUNCH',
  ) {
    if (userIds.length === 0) return;
    await this.prisma.escalationNotification.createMany({
      data: userIds.map((userId) => ({
        ticketId,
        levelId: level.id,
        userId,
        channel: 'push',
        attempt,
        kind,
      })),
    });
  }

  private async markResponded(ticketId: string, userId: string) {
    await this.prisma.escalationNotification.updateMany({
      where: { ticketId, userId, responded: false },
      data: { responded: true, respondedAt: new Date() },
    });
  }

  private event(
    ticketId: string,
    type: string,
    userId: string | null,
    level: number | null,
  ) {
    return this.prisma.escalationEvent.create({
      data: { ticketId, type, userId, level },
    });
  }

  private async userNames(ids: string[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  /** Regles d'une societe, chargees une fois par passage. */
  private rulesCache() {
    const cache = new Map<string, Promise<RuleWithLevels[]>>();
    return (companyId: string) => {
      let rules = cache.get(companyId);
      if (!rules) {
        rules = this.escalation.activeRules(companyId);
        cache.set(companyId, rules);
      }
      return rules;
    };
  }

  /**
   * Temps reel. La passerelle est resolue a l'usage : le module MQTT importe
   * deja celui-ci, l'importer en retour ferait un cycle.
   */
  private emit(ticket: Ticket, extra: Record<string, unknown> = {}) {
    try {
      this.moduleRef
        .get(EventsGateway, { strict: false })
        .emitEscalationUpdate(ticket.machine.companyId, {
          repairOrderId: ticket.id,
          ...extra,
        });
    } catch (err) {
      this.logger.debug(
        `escalation:update non diffuse : ${(err as Error).message}`,
      );
    }
  }
}

// ============================================================================

function ladderOf(rule: RuleWithLevels): LadderLevel[] {
  return orderLevels(rule.levels).map((l) => ({
    id: l.id,
    level: l.level,
    name: l.name,
    delayMinutes: l.delayMinutes,
    maxAttempts: l.maxAttempts,
    remindPrevious: l.remindPrevious,
    userIds: l.users.map((u) => u.userId),
  }));
}

function isRunning(t: RepairOrder) {
  return (
    ACTIVE_STATUSES.includes(t.status as (typeof ACTIVE_STATUSES)[number]) &&
    !t.escalationAckAt &&
    !t.escalationExhaustedAt
  );
}

/** Debut de l'echelle en cours : la reouverture la redemarre. */
function runStart(t: RepairOrder) {
  return t.status === 'REOPENED' && t.reopenedAt ? t.reopenedAt : t.createdAt;
}

function minutesSince(from: Date, now: Date) {
  return Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60_000));
}

function sameCompany(
  ticket: { machine: { companyId: string } },
  user: AuthUser,
) {
  return (
    user.role === 'SUPER_ADMIN' || ticket.machine.companyId === user.companyId
  );
}

function alertMessage(
  index: number,
  attempt: number,
  max: number,
  levelName: string,
  machine: string,
  minutes: number,
  description: string | null,
) {
  const detail = description?.slice(0, 100) || 'Intervention requise.';
  if (index === 1 && attempt === 1)
    return { title: `Intervention — ${machine}`, body: detail };
  if (index === 1) {
    return {
      title: `Rappel ${attempt}/${max} — ${machine}`,
      body: `Toujours sans prise en charge depuis ${minutes} min. ${detail}`,
    };
  }
  return {
    title: `Escalade ${levelName} — ${machine}`,
    body: `Techniciens alertés, aucune réponse depuis ${minutes} min (alerte ${attempt}/${max}). ${detail}`,
  };
}

type NotificationRow = {
  sentAt: Date;
  kind: string;
  attempt: number;
  levelId: string;
  responded: boolean;
  user: { id: string; name: string };
  level: { name: string };
};
type EventRow = {
  createdAt: Date;
  type: string;
  level: number | null;
  user: { id: string; name: string } | null;
};

/**
 * Historique lisible : les envois d'un meme pas (meme nature, niveau,
 * tentative, seconde) regroupes en une ligne avec leurs destinataires.
 */
function buildTimeline(
  notifications: NotificationRow[],
  events: EventRow[],
  indexOf: Map<string, number>,
) {
  const sends = new Map<
    string,
    {
      at: Date;
      type: string;
      level: number | null;
      levelName: string;
      attempt: number;
      users: { id: string; name: string; responded: boolean }[];
    }
  >();
  for (const n of notifications) {
    const key = `${n.kind}|${n.levelId}|${n.attempt}|${Math.floor(n.sentAt.getTime() / 1000)}`;
    let entry = sends.get(key);
    if (!entry) {
      entry = {
        at: n.sentAt,
        type: n.kind,
        level: indexOf.get(n.levelId) ?? null,
        levelName: n.level.name,
        attempt: n.attempt,
        users: [],
      };
      sends.set(key, entry);
    }
    entry.users.push({
      id: n.user.id,
      name: n.user.name,
      responded: n.responded,
    });
  }
  const others = events.map((e) => ({
    at: e.createdAt,
    type: e.type,
    level: e.level,
    by: e.user,
  }));
  return [...sends.values(), ...others].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
}
