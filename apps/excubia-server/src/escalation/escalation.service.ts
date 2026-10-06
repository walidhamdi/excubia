import { Inject, Injectable, Logger } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { resolveTargetCompany } from '../auth/company-scope';
import { companyIdScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';
import { ReinforcementService } from './reinforcement.service';
import { PlannedStopsService } from './planned-stops.service';
import { EscalationDeliveryService } from './escalation-delivery.service';
import { matchRule, RULE_WITH_LEVELS, type RuleWithLevels } from './rule-matching';

/**
 * Façade exposing the escalation public surface used by EscalationController
 * (and by MqttGatewayService for triggerEscalation + isPlannedStop). Owns
 * rule/level CRUD, rule matching, escalation triggering, verifyResolution and
 * getEscalationHistory directly; delegates Reinforcement / Downtime / Planned
 * Stops to dedicated sibling services (extracted per domain-map D7/D8/D9).
 *
 * Behavior preserved 100% — every public method signature matches the
 * pre-cleanup EscalationService verbatim. The @Cron job was moved to
 * EscalationCronService (sibling); MqttGatewayService still imports
 * EscalationService and uses triggerEscalation / isPlannedStop unchanged.
 */
/** Un niveau tel que le formulaire l'envoie. `id` absent = niveau a creer. */
export interface RuleLevelInput {
  id?: string;
  name: string;
  level: number;
  delayMinutes: number;
  maxAttempts?: number;
  remindPrevious?: boolean;
  channels: string[];
  userIds: string[];
}

/** Champs d'une regle qu'un client a le droit de definir. */
export interface RuleInput {
  name?: string;
  /** Machine ciblee. Null = regle par criteres (le fonctionnement historique). */
  machineId?: string | null;
  zone?: string | null;
  brand?: string | null;
  machineType?: string | null;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | null;
  isDefault?: boolean;
  isActive?: boolean;
}

/**
 * Ne retient que les champs autorises.
 *
 * Liste BLANCHE et non liste noire : avec une liste noire, tout champ ajoute
 * au modele demain serait acceptable par defaut — y compris `companyId` si on
 * l'oubliait.
 */
const pickRuleFields = (data: RuleInput) => ({
  ...(data.name !== undefined ? { name: data.name.trim() } : {}),
  ...(data.machineId !== undefined ? { machineId: data.machineId || null } : {}),
  ...(data.zone !== undefined ? { zone: data.zone || null } : {}),
  ...(data.brand !== undefined ? { brand: data.brand || null } : {}),
  ...(data.machineType !== undefined ? { machineType: data.machineType || null } : {}),
  ...(data.priority !== undefined ? { priority: data.priority } : {}),
  ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
  ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
});

/** Champs propres d'un niveau, tels que le formulaire les envoie. */
const levelPayload = (input: RuleLevelInput) => ({
  name: input.name.trim(),
  level: input.level,
  delayMinutes: input.delayMinutes,
  ...(input.maxAttempts !== undefined ? { maxAttempts: input.maxAttempts } : {}),
  ...(input.remindPrevious !== undefined ? { remindPrevious: input.remindPrevious } : {}),
  channels: input.channels ?? [],
});

@Injectable()
export class EscalationService {
  private readonly logger = new Logger(EscalationService.name);

  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private reinforcement: ReinforcementService,
    private plannedStops: PlannedStopsService,
    private delivery: EscalationDeliveryService,
  ) {}

  // ============================================
  // RÈGLES D'ESCALADE (configurées par l'admin)
  // ============================================

  /**
   * `companyId` est marque par TenantPrisma pour un CLIENT_ADMIN ; le cast le
   * rend acceptable au typage sans permettre a l'appelant de le fournir.
   */
  /**
   * Cree une regle dans une societe.
   *
   * La societe cible passe par `resolveTargetCompany`, le meme helper que les
   * machines, les zones et le personnel : un SUPER_ADMIN doit la DESIGNER (il
   * n'en possede aucune, l'extension tenant n'a donc rien a apposer), et tout
   * autre role est epingle a la sienne — nommer celle du voisin renvoie 403
   * plutot que d'etre silencieusement corrige.
   */
  async createRule(
    data: RuleInput & { name: string; companyId?: string; levels?: RuleLevelInput[] },
    user: AuthUser,
  ) {
    const companyId = resolveTargetCompany(user, data.companyId);

    // Regle, niveaux et destinataires en UNE ecriture imbriquee. Les creer en
    // plusieurs appels laissait une regle sans destinataire des que l'un
    // echouait — une regle qui ne previent personne, l'exact contraire de son
    // objet.
    //
    // Pas de `$transaction` interactive : TenantPrisma verifie le parent de
    // chaque niveau cree au premier niveau d'appel, sur une connexion HORS
    // transaction — la regle pas encore committee y est invisible, et la
    // creation echouait en « escalationRule … hors de votre societe ». Les
    // ecritures imbriquees ne passent pas par l'extension et sont atomiques
    // par construction ; leur parent est la regle que l'on marque ici.
    return this.prisma.escalationRule.create({
      data: {
        ...pickRuleFields(data),
        name: data.name.trim(),
        companyId,
        levels: {
          create: (data.levels ?? []).map((level) => ({
            ...levelPayload(level),
            users: { create: (level.userIds ?? []).map((userId) => ({ userId })) },
          })),
        },
      } as never,
      // Ordre du rang, puis de creation : deux niveaux au MEME rang existent
      // dans les donnees heritees de l'ancien ecran, et un tri sur le seul
      // rang les rendrait interchangeables d'un chargement a l'autre.
      include: {
        levels: {
          include: { users: true },
          orderBy: [{ level: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
  }

  /**
   * Ecrit un niveau et ses destinataires. Cree ou met a jour selon `id`.
   *
   * Les destinataires sont remplaces en bloc : ce sont de simples lignes de
   * jointure, les diffuser une a une n'apporterait rien et laisserait des
   * etats intermediaires visibles.
   */
  private async writeLevel(tx: any, ruleId: string, input: RuleLevelInput) {
    // Destinataires en ecriture imbriquee : un `escalationLevelUser.create`
    // separe ferait verifier par TenantPrisma un niveau tout juste cree, donc
    // invisible hors de cette transaction (voir `createRule`).
    const users = (input.userIds ?? []).map((userId) => ({ userId }));

    return input.id
      ? tx.escalationLevel.update({
          where: { id: input.id },
          data: { ...levelPayload(input), users: { deleteMany: {}, create: users } },
        })
      : tx.escalationLevel.create({
          data: { ...levelPayload(input), ruleId, users: { create: users } },
        });
  }

  /**
   * Regles d'escalade de la societe. Elles portent un `companyId` en propre :
   * le filtre est direct, contrairement aux evenements et aux ordres.
   */
  async getRules(user?: AuthUser, companyId?: string) {
    return this.prisma.escalationRule.findMany({
      where: companyIdScope(user, companyId),
            // Ordre du rang, puis de creation : deux niveaux au MEME rang existent
      // dans les donnees heritees de l'ancien ecran, et un tri sur le seul
      // rang les rendrait interchangeables d'un chargement a l'autre.
      include: {
        levels: {
          include: { users: true },
          orderBy: [{ level: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
  }

  // ============================================
  // NIVEAUX D'ESCALADE (extensibles)
  // ============================================

  async addLevel(data: {
    ruleId: string;
    name: string;
    level: number;
    delayMinutes: number;
    maxAttempts?: number;
    remindPrevious?: boolean;
    channels?: string[];
    userIds?: string[];
  }) {
    const escalationLevel = await this.prisma.escalationLevel.create({
      data: {
        ruleId: data.ruleId,
        name: data.name,
        level: data.level,
        delayMinutes: data.delayMinutes,
        ...(data.maxAttempts !== undefined ? { maxAttempts: data.maxAttempts } : {}),
        ...(data.remindPrevious !== undefined ? { remindPrevious: data.remindPrevious } : {}),
        channels: data.channels ?? [],
      },
    });

    // Ajouter les utilisateurs à ce niveau
    for (const userId of data.userIds ?? []) {
      await this.prisma.escalationLevelUser.create({
        data: { levelId: escalationLevel.id, userId },
      });
    }

    return escalationLevel;
  }

  // ============================================
  // TROUVER LA BONNE RÈGLE POUR UN TICKET
  // ============================================

  async findMatchingRule(ticket: { machineId: string; priority: string }) {
    const machine = await this.prisma.machine.findUnique({
      where: { id: ticket.machineId },
      select: { id: true, companyId: true, zone: true, brand: true, type: true },
    });
    if (!machine) return null;
    return matchRule(await this.activeRules(machine.companyId), machine, ticket.priority);
  }

  /**
   * Les regles ACTIVES d'une societe, niveaux et destinataires compris, en
   * une requete. Voir `matchRule` pour la precedence.
   *
   * La borne de societe est ecrite ici EXPLICITEMENT et non laissee a
   * l'extension tenant : le rapprochement se fait par EGALITE DE LIBELLE
   * (zone, marque, type), et sans elle deux usines ayant chacune une
   * « Zone A » partageraient leurs regles. Cette methode est aussi appelee
   * depuis le gateway MQTT et le cron, hors contexte de requete — l'extension
   * y serait inerte.
   */
  activeRules(companyId: string): Promise<RuleWithLevels[]> {
    return this.prisma.escalationRule.findMany({
      where: { isActive: true, companyId },
      include: RULE_WITH_LEVELS,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  // ============================================
  // DÉCLENCHER L'ESCALADE POUR UN TICKET
  // ============================================

  /**
   * Declenchement MANUEL d'un niveau (`POST /escalation/trigger`), hors de
   * l'echelle automatique — celle-ci vit dans `EscalationLadderService`.
   *
   * `rule` : la regle deja trouvee par l'appelant pour CE ticket, s'il l'a.
   */
  async triggerEscalation(ticketId: string, levelNumber: number, rule?: RuleWithLevels | null) {
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });

    if (!ticket || ticket.status === 'CLOSED' || ticket.status === 'VERIFIED') return;
    // Si assigné, pas d'escalade (mais downtime continue)
    if (ticket.status === 'ASSIGNED' || ticket.status === 'IN_PROGRESS') return;

    rule ??= await this.findMatchingRule({
      machineId: ticket.machineId,
      priority: ticket.priority,
    });

    if (!rule) return;

    const level = rule.levels.find((l) => l.level === levelNumber);
    if (!level) return;

    // Une trace par PERSONNE, pas par (personne, canal) : seul le push est
    // livre, et un niveau sans canal ne laissait aucune trace — le cron le
    // redeclenchait donc toutes les 30 s.
    const userIds = [...new Set(level.users.map((u) => u.userId))];
    await this.prisma.escalationNotification.createMany({
      data: userIds.map((userId) => ({
        ticketId,
        levelId: level.id,
        userId,
        channel: level.channels[0] ?? 'push',
      })),
    });

    const machineName = ticket.machine?.name ?? 'machine inconnue';
    await this.delivery.deliver(
      {
        ticketId,
        label: `Niveau ${levelNumber} · ${machineName} (manuel)`,
        userIds,
        title: `Niveau ${levelNumber} — ${machineName}`,
        body: ticket.description?.slice(0, 120) || 'Intervention requise.',
        data: { escalationLevel: levelNumber, kind: 'ALERT' },
      },
      `manual__${level.id}__${Date.now()}`,
    );

    return { level: levelNumber, notified: level.users.length, channels: level.channels };
  }

  // ============================================
  // DEMANDE DE RENFORT — delegated to ReinforcementService (D7)
  // ============================================

  requestReinforcement(data: {
    ticketId: string;
    requestedById: string;
    requestedToId: string;
    message?: string;
    audioUrl?: string;
  }) {
    return this.reinforcement.requestReinforcement(data);
  }

  respondReinforcement(id: string, accept: boolean) {
    return this.reinforcement.respondReinforcement(id, accept);
  }

  getReinforcementsByTicket(ticketId: string) {
    return this.reinforcement.getReinforcementsByTicket(ticketId);
  }

  // ============================================
  // VÉRIFICATION POST-RÉSOLUTION
  // ============================================

  async verifyResolution(ticketId: string, sensorData: {
    currentOk: boolean;
    vibrationOk: boolean;
    towerOk: boolean;
    visionOk: boolean;
  }) {
    const allOk = sensorData.currentOk && sensorData.vibrationOk
      && sensorData.towerOk && sensorData.visionOk;

    if (allOk) {
      await this.prisma.repairOrder.update({
        where: { id: ticketId },
        data: {
          verificationStatus: 'PASSED',
          verificationDetails: sensorData as any,
          verifiedAt: new Date(),
          status: 'VERIFIED',
        },
      });
      this.logger.log(`[VÉRIFICATION] Ticket ${ticketId} → VALIDÉ par capteurs ✅`);
    } else {
      await this.prisma.repairOrder.update({
        where: { id: ticketId },
        data: {
          verificationStatus: 'FAILED',
          verificationDetails: sensorData as any,
          status: 'REOPENED',
          reopenedAt: new Date(),
          reopenReason: 'Capteurs indiquent que la machine est toujours en panne',
          inconsistencyDetected: true,
          inconsistencyDetails: `Capteurs: courant=${sensorData.currentOk}, vibration=${sensorData.vibrationOk}, tour=${sensorData.towerOk}, vision=${sensorData.visionOk}`,
        },
      });
      this.logger.warn(`[VÉRIFICATION] Ticket ${ticketId} → ÉCHOUÉ ❌ Machine toujours en panne`);
    }

    return { ticketId, passed: allOk, details: sensorData };
  }

  // ============================================
  // ARRÊTS PLANIFIÉS — delegated to PlannedStopsService (D9)
  // ============================================

  createPlannedStop(data: {
    machineId: string;
    type: 'SHIFT_CHANGE' | 'BREAK' | 'PREVENTIVE' | 'PRODUCTION_CHANGE' | 'CALIBRATION' | 'WEEKEND' | 'CUSTOM';
    description?: string;
    startAt: string;
    endAt: string;
    isRecurring?: boolean;
    recurrence?: string;
    createdBy: string;
  }) {
    return this.plannedStops.createPlannedStop(data);
  }

  getPlannedStops(machineId?: string) {
    return this.plannedStops.getPlannedStops(machineId);
  }

  deletePlannedStop(id: string) {
    return this.plannedStops.deletePlannedStop(id);
  }

  isPlannedStop(machineId: string): Promise<boolean> {
    return this.plannedStops.isPlannedStop(machineId);
  }

  // ============================================
  // RULE / LEVEL UPDATES + DELETES
  // ============================================

  /**
   * Modifie une regle. Champs BLANCS-LISTES, et `companyId` n'en fait pas
   * partie.
   *
   * Le filtre de lecture empechait bien un CLIENT_ADMIN de VOIR la regle d'une
   * autre societe, mais rien ne l'empechait d'envoyer `companyId` dans le
   * corps du PUT : sa propre regle changeait alors de proprietaire, et il
   * ecrivait donc chez le voisin. Une frontiere qui ne tient qu'en lecture
   * n'est pas une frontiere.
   *
   * `levels` est ecarte aussi : les niveaux ont leurs propres endpoints, les
   * accepter ici ferait deux chemins d'ecriture pour la meme donnee.
   */
  async updateRule(id: string, data: RuleInput & { levels?: RuleLevelInput[] }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.escalationLevel.findMany({ where: { ruleId: id }, select: { id: true } });
      await tx.escalationRule.update({ where: { id }, data: pickRuleFields(data) });

      if (data.levels) {
        const existing = await tx.escalationLevel.findMany({
          where: { ruleId: id },
          select: { id: true, _count: { select: { notifications: true } } },
        });
        const kept = new Set(data.levels.map((l) => l.id).filter(Boolean));

        // Niveaux retires du formulaire. Un niveau qui a DEJA notifie
        // quelqu'un n'est pas supprime : sa suppression effacerait
        // l'historique d'escalade qui s'y rattache (FK RESTRICT, et c'est
        // voulu). On le laisse en place plutot que de perdre le passe.
        for (const level of existing) {
          if (kept.has(level.id)) continue;
          if (level._count.notifications > 0) {
            this.logger.warn(
              `Niveau ${level.id.slice(0, 8)} conserve : ${level._count.notifications} notification(s) s'y rattachent`,
            );
            continue;
          }
          await tx.escalationLevelUser.deleteMany({ where: { levelId: level.id } });
          await tx.escalationLevel.delete({ where: { id: level.id } });
        }

        for (const level of data.levels) {
          await this.writeLevel(tx, id, level);
        }
      }

      return tx.escalationRule.findUnique({
        where: { id },
              // Ordre du rang, puis de creation : deux niveaux au MEME rang existent
      // dans les donnees heritees de l'ancien ecran, et un tri sur le seul
      // rang les rendrait interchangeables d'un chargement a l'autre.
      include: {
        levels: {
          include: { users: true },
          orderBy: [{ level: 'asc' }, { createdAt: 'asc' }],
        },
      },
      });
    });
  }

  async updateLevel(id: string, data: any) {
    const { userIds, ...levelData } = data;
    // Update level basic fields
    const updated = await this.prisma.escalationLevel.update({ where: { id }, data: levelData });
    // Si userIds fournis, mettre à jour les assignations
    if (Array.isArray(userIds)) {
      await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: id } });
      for (const userId of userIds) {
        await this.prisma.escalationLevelUser.create({
          data: { levelId: id, userId }
        });
      }
    }
    return updated;
  }

  async deleteRule(id: string) {
    const levels = await this.prisma.escalationLevel.findMany({ where: { ruleId: id } });
    for (const level of levels) {
      await this.prisma.escalationNotification.deleteMany({ where: { levelId: level.id } });
      await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: level.id } });
    }
    await this.prisma.escalationLevel.deleteMany({ where: { ruleId: id } });
    return this.prisma.escalationRule.delete({ where: { id } });
  }

  async deleteLevel(id: string) {
    await this.prisma.escalationNotification.deleteMany({ where: { levelId: id } });
    await this.prisma.escalationLevelUser.deleteMany({ where: { levelId: id } });
    return this.prisma.escalationLevel.delete({ where: { id } });
  }

  // ============================================
  // HISTORIQUE ESCALADE PAR TICKET
  // ============================================

  async getEscalationHistory(ticketId: string) {
    return this.prisma.escalationNotification.findMany({
      where: { ticketId },
      include: { level: true, user: true },
      orderBy: { sentAt: 'asc' },
    });
  }
}
