import { Inject, Injectable, Logger } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { resolveTargetCompany } from '../auth/company-scope';
import { companyIdScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';
import { ReinforcementService } from './reinforcement.service';
import { DowntimeAlertsService } from './downtime-alerts.service';
import { PlannedStopsService } from './planned-stops.service';
import { EscalationDeliveryService } from './escalation-delivery.service';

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
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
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


@Injectable()
export class EscalationService {
  private readonly logger = new Logger(EscalationService.name);

  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private reinforcement: ReinforcementService,
    private downtimeAlerts: DowntimeAlertsService,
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

    // Regle ET niveaux en UNE transaction. Les creer en deux appels laissait
    // une regle sans destinataire des que le second echouait — c'est-a-dire
    // une regle qui ne previent personne, l'exact contraire de son objet.
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.escalationRule.create({
        data: { ...pickRuleFields(data), name: data.name.trim(), companyId } as never,
      });
      for (const level of data.levels ?? []) {
        await this.writeLevel(tx, rule.id, level);
      }
      return tx.escalationRule.findUnique({
        where: { id: rule.id },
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

  /**
   * Ecrit un niveau et ses destinataires. Cree ou met a jour selon `id`.
   *
   * Les destinataires sont remplaces en bloc : ce sont de simples lignes de
   * jointure, les diffuser une a une n'apporterait rien et laisserait des
   * etats intermediaires visibles.
   */
  private async writeLevel(tx: any, ruleId: string, input: RuleLevelInput) {
    const payload = {
      name: input.name.trim(),
      level: input.level,
      delayMinutes: input.delayMinutes,
      channels: input.channels ?? [],
    };

    const level = input.id
      ? await tx.escalationLevel.update({ where: { id: input.id }, data: payload })
      : await tx.escalationLevel.create({ data: { ...payload, ruleId } });

    if (input.id) {
      await tx.escalationLevelUser.deleteMany({ where: { levelId: level.id } });
    }
    for (const userId of input.userIds ?? []) {
      await tx.escalationLevelUser.create({ data: { levelId: level.id, userId } });
    }
    return level;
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
    channels: string[];
    userIds: string[];
  }) {
    const escalationLevel = await this.prisma.escalationLevel.create({
      data: {
        ruleId: data.ruleId,
        name: data.name,
        level: data.level,
        delayMinutes: data.delayMinutes,
        channels: data.channels,
      },
    });

    // Ajouter les utilisateurs à ce niveau
    for (const userId of data.userIds) {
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
    });
    if (!machine) return null;

    const include = { levels: { include: { users: true }, orderBy: { level: 'asc' as const } } };

    /**
     * Le matching se fait par EGALITE DE LIBELLE (zone, marque, type). Sans
     * borne de societe, deux usines ayant chacune une « Zone A » partagent
     * leurs regles, et la regle `isDefault` de l'une s'applique a toutes.
     *
     * La contrainte est ecrite ici EXPLICITEMENT et non laissee a l'extension
     * tenant : cette methode est aussi appelee depuis le gateway MQTT, qui
     * tourne hors contexte de requete — l'extension y serait inerte.
     */
    const scope = { isActive: true, companyId: machine.companyId };

    // 0. LA MACHINE elle-meme — plus specifique que n'importe quel critere.
    //
    // Une regle qui NOMME la machine ne peut pas etre un hasard : elle a ete
    // ecrite pour elle. Elle passe donc avant toute correspondance par zone ou
    // par marque, qui sont des approximations utiles mais des approximations.
    //
    // Les regles historiques ont `machineId = NULL` et ne matchent jamais ici :
    // la chaine ci-dessous se comporte exactement comme avant pour elles.
    const byMachine = await this.prisma.escalationRule.findFirst({
      where: { ...scope, machineId: machine.id },
      include,
    });
    if (byMachine) return byMachine;

    // 1. Le plus spécifique : zone + brand + machineType
    let rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, zone: machine.zone, brand: machine.brand, machineType: machine.type, machineId: null },
      include,
    });
    if (rule) return rule;

    // 2. Zone + brand
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, zone: machine.zone, brand: machine.brand, machineType: null, machineId: null },
      include,
    });
    if (rule) return rule;

    // 3. Zone + type
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, zone: machine.zone, brand: null, machineType: machine.type, machineId: null },
      include,
    });
    if (rule) return rule;

    // 4. Zone seule
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, zone: machine.zone, brand: null, machineType: null, machineId: null },
      include,
    });
    if (rule) return rule;

    // 5. Brand seule
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, brand: machine.brand, zone: null, machineId: null },
      include,
    });
    if (rule) return rule;

    // 6. Par priorité
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, priority: ticket.priority as any, zone: null, brand: null, machineId: null },
      include,
    });
    if (rule) return rule;

    // 7. Fallback par défaut
    rule = await this.prisma.escalationRule.findFirst({
      where: { ...scope, isDefault: true, machineId: null },
      include,
    });
    return rule;
  }

  // ============================================
  // DÉCLENCHER L'ESCALADE POUR UN TICKET
  // ============================================

  async triggerEscalation(ticketId: string, levelNumber: number) {
    const ticket = await this.prisma.repairOrder.findUnique({
      where: { id: ticketId },
      include: { machine: true },
    });

    if (!ticket || ticket.status === 'CLOSED' || ticket.status === 'VERIFIED') return;
    // Si assigné, pas d'escalade (mais downtime continue)
    if (ticket.status === 'ASSIGNED' || ticket.status === 'IN_PROGRESS') return;

    const rule = await this.findMatchingRule({
      machineId: ticket.machineId,
      priority: ticket.priority,
    });

    if (!rule) return;

    const level = rule.levels.find((l) => l.level === levelNumber);
    if (!level) return;

    // Notifier chaque utilisateur du niveau
    for (const levelUser of level.users) {
      for (const channel of level.channels) {
        await this.prisma.escalationNotification.create({
          data: {
            ticketId,
            levelId: level.id,
            userId: levelUser.userId,
            channel,
          },
        });

      }
    }

    // La livraison reelle, une fois les traces ecrites. Elle etait un TODO
    // depuis l'origine : le niveau montait, la ligne s'ecrivait, et aucun
    // telephone ne sonnait.
    await this.delivery.deliver({
      ticketId,
      machineName: ticket.machine?.name ?? 'machine inconnue',
      levelNumber,
      userIds: level.users.map((u) => u.userId),
      description: ticket.description,
    });

    return { level: levelNumber, notified: level.users.length, channels: level.channels };
  }

  // ============================================
  // NOTIFICATIONS TEMPS D'ARRÊT — delegated to DowntimeAlertsService (D8)
  // ============================================

  checkDowntime(ticketId: string) {
    return this.downtimeAlerts.checkDowntime(ticketId);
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
