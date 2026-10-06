import { BadRequestException, ConflictException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { resolveCompanyFilter } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildGroupedOrdersPage,
  requireCompanyScope,
  type GroupedOrdersFilters,
  type GroupedOrdersPage,
} from './grouped-orders.query';
import { KnowledgeBaseRecorder } from './knowledge-base-recorder';
import { RepairOrderFeedbackStatsService } from './repair-order-feedback-stats.service';
import { EscalationDeliveryService } from '../escalation/escalation-delivery.service';
import { EscalationService } from '../escalation/escalation.service';
import { EscalationLadderService } from '../escalation/escalation-ladder.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { thresholdsFor } from '../mqtt-gateway/sensor-thresholds';
import {
  feedbackTypeFor,
  validationLabelFor,
  LABEL_PROTOCOL_VERSION,
  type ActionTakenCode,
  type ComponentCode,
  type Decision,
  type FalseAlarmReason,
  type FaultTypeCode,
  type RootCauseCode,
  UNKNOWN,
  NOT_APPLICABLE,
} from '../common/vocabularies';

/**
 * Options FACULTATIVES des listes plates d'ordres.
 *
 * Absentes, la reponse est celle d'avant, octet pour octet : un tableau
 * COMPLET. Tous les clients (dashboard React, Angular, mobile) comptent sur ce
 * tableau entier — un badge d'ordres ouverts, une liste — et une pagination
 * par defaut les tronquerait en silence. Elles permettent en revanche a un
 * client de ne demander que ce qu'il lit.
 */
export interface ListOptions {
  /** Ne garder que les ordres de ce code defaut. */
  errorCode?: string;
  /** Au plus N ordres (les plus recents). Borne par le controleur. */
  limit?: number;
  offset?: number;
}

const listFilter = (o: ListOptions) => (o.errorCode ? { errorCode: o.errorCode } : {});
const listPage = (o: ListOptions) => ({
  ...(o.limit !== undefined ? { take: o.limit } : {}),
  ...(o.offset ? { skip: o.offset } : {}),
});


@Injectable()
export class RepairOrdersService {
  private readonly logger = new Logger(RepairOrdersService.name);

  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    // Client BRUT, uniquement pour la vue groupee (SQL brut). Voir
    // `grouped-orders.query.ts` : une requete brute echappe a TenantPrisma, et
    // injecter le client tenant pour l'executer donnerait l'illusion d'une
    // protection absente. Mieux vaut un client qui ne filtre rien, assume, et
    // un filtre societe explicite.
    private rawPrisma: PrismaService,
    private knowledgeBaseRecorder: KnowledgeBaseRecorder,
    private feedbackStats: RepairOrderFeedbackStatsService,
    private escalationDelivery: EscalationDeliveryService,
    private escalation: EscalationService,
    private ladder: EscalationLadderService,
    // Meme motif que `ValidationRequestsService` : le gateway vit dans
    // MqttGatewayModule, d'ou le forwardRef.
    @Inject(forwardRef(() => EventsGateway))
    private readonly gateway: EventsGateway,
  ) {}

  /**
   * Filtre societe d'une liste d'ordres.
   *
   * Un ordre n'a pas de `companyId` : il appartient a une MACHINE, qui elle
   * appartient a une societe. Le filtre passe donc par la relation — c'est
   * aussi la regle que TenantPrisma applique deja pour borner un CLIENT_ADMIN.
   *
   * Ne mord que pour un SUPER_ADMIN, dont les lectures ne sont pas scopees :
   * c'est le selecteur de societe du dashboard. Pour tous les autres roles
   * TenantPrisma a deja filtre, et ceci resout a rien.
   */
  private companyScope(user?: AuthUser, companyId?: string) {
    if (!user) return {};
    const filter = resolveCompanyFilter(user, companyId);
    return 'companyId' in filter ? { machine: { companyId: filter.companyId } } : {};
  }

  /**
   * Diffuse le nouvel etat d'un ordre a sa societe (`repair-order:update`).
   *
   * Sans lui, seule la CREATION etait poussee : la pastille « non pris en
   * charge » du dashboard montait en direct mais ne redescendait qu'au
   * sondage suivant. Best effort — un socket qui echoue ne doit jamais faire
   * echouer la transition elle-meme.
   */
  private async notifyUpdate(id: string) {
    try {
      const order = await this.prisma.repairOrder.findFirst({
        where: { id },
        select: { id: true, status: true, machineId: true, machine: { select: { companyId: true } } },
      });
      if (!order?.machine) return;
      const { machine, ...payload } = order;
      this.gateway.emitRepairOrderUpdate(machine.companyId, payload);
    } catch (err) {
      this.logger.warn(`Diffusion de l'ordre ${id} impossible : ${(err as Error).message}`);
    }
  }

  async findAll(user?: AuthUser, companyId?: string, options: ListOptions = {}) {
    return this.prisma.repairOrder.findMany({
      where: { ...this.companyScope(user, companyId), ...listFilter(options) },
      include: { machine: true, assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
      ...listPage(options),
    });
  }

  /**
   * Le detail d'un ordre, AVEC le contexte de detection.
   *
   * `include: { validationRequest: true }` renverrait toujours `null` : cette
   * relation passe par `repairOrderId`, qui n'etait ecrite nulle part avant ce
   * lot. La recherche se fait donc par `eventId`, et la colonne se remplit a la
   * cloture.
   *
   * CE QUE CE CONTEXTE SERT. Le technicien doit voir SUR QUOI on lui demande de
   * se prononcer — quelle metrique, quelle bande, quelle fenetre. Etiqueter sans
   * ce contexte, c'est repondre de memoire ; et une etiquette posee de memoire
   * vaut moins qu'un champ vide, parce qu'elle a l'air d'une donnee.
   */
  async findOne(id: string) {
    const order = await this.prisma.repairOrder.findUnique({
      where: { id },
      include: { machine: true, assignedTo: true, event: true, escalations: true },
    });
    if (!order) return order;

    const detection = order.eventId
      ? await this.prisma.validationRequest.findFirst({
          where: { eventId: order.eventId, kind: 'FAULT_REAL' },
          select: {
            id: true,
            metric: true,
            detectedEventType: true,
            windowStart: true,
            windowEnd: true,
            machineRegime: true,
            policyVersion: true,
            status: true,
            label: true,
          },
        })
      : null;

    // LES SEUILS DU CLASSIFIEUR, joints au contexte.
    //
    // Ils vivaient dans `sensor-thresholds.ts` et n'etaient exposes nulle part :
    // le technicien voyait « OVERCURRENT » sans savoir a partir de quelle valeur
    // le systeme considere qu'il y a surintensite. Juger une mesure sans
    // connaitre le seuil, c'est juger de memoire.
    //
    // LECTURE SEULE, et derives d'une constante — aucune colonne, aucun stockage.
    const thresholds = detection ? thresholdsFor(detection.metric) : null;

    // `null` EXPLICITE et non champ absent : « cette panne n'a pas de fenetre
    // d'apprentissage » est une information que l'ecran doit pouvoir afficher,
    // pas un silence a interpreter.
    return { ...order, detection: detection ? { ...detection, thresholds } : null };
  }

  /**
   * Meme regle que la creation automatique : PAS DE POLITIQUE, PAS D'ORDRE.
   *
   * La difference est le destinataire du refus. Sur le chemin MQTT il n'y a
   * personne pour lire, donc on log et on s'arrete. Ici quelqu'un est devant
   * l'ecran — le message doit lui dire QUELLE machine et OU aller la corriger,
   * sinon il retentera trois fois avant d'appeler.
   */
  async create(data: {
    machineId: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    description?: string;
    errorCode?: string;
  }) {
    const policy = await this.escalation.findMatchingRule({
      machineId: data.machineId,
      priority: data.priority ?? 'MEDIUM',
    });
    if (!policy) {
      const machine = await this.prisma.machine.findUnique({
        where: { id: data.machineId },
        select: { name: true },
      });
      throw new BadRequestException(
        `Aucune politique d'escalade ne couvre la machine ${machine?.name ?? data.machineId}. ` +
          `Un ordre ouvert ici ne previendrait personne. ` +
          `Configurez une regle dans Reglages > Escalade avant de creer cet ordre.`,
      );
    }

    const order = await this.prisma.repairOrder.create({
      data,
      include: { machine: true },
    });
    // Meme depart que sur le chemin MQTT : le niveau 1 est alerte tout de
    // suite. Un ordre cree a la main attendait jusqu'ici le passage du cron.
    try {
      await this.ladder.start(order.id, policy);
    } catch (err) {
      this.logger.warn(`Escalade non demarree (${order.id}): ${(err as Error).message}`);
    }
    await this.notifyUpdate(order.id);
    return order;
  }

  /**
   * Prise en charge d'un ordre.
   *
   * Passer en `ASSIGNED` arretait deja l'horloge d'escalade — le cron ne
   * traite que les ordres `OPEN`. Ce qui manquait, c'est la trace : les
   * colonnes `responded` / `respondedAt` d'`EscalationNotification` existaient
   * depuis l'origine et n'etaient ECRITES NULLE PART. On savait qui aurait du
   * etre prevenu, jamais si quelqu'un avait repondu.
   *
   * Elles disent desormais quelque chose — et c'est la mesure qui permettra de
   * repondre a « nos escalades servent-elles a quelque chose ? ».
   */
  async assign(id: string, userId: string) {
    const order = await this.prisma.repairOrder.update({
      where: { id },
      data: { userId, status: 'ASSIGNED' },
    });
    // Best effort : une trace d'escalade qui echoue ne doit pas empecher un
    // technicien de prendre une intervention.
    try {
      await this.escalationDelivery.acknowledge(id, userId);
    } catch (err) {
      this.logger.warn(`Accuse d'escalade non enregistre (${id}): ${(err as Error).message}`);
    }
    await this.notifyUpdate(id);
    return order;
  }

  async start(id: string) {
    const order = await this.prisma.repairOrder.update({
      where: { id },
      data: { status: 'IN_PROGRESS' },
    });
    await this.notifyUpdate(id);
    return order;
  }

  /**
   * PRENDRE LA RESPONSABILITE d'un ordre. Le seul geste du terrain.
   *
   * Remplace l'enchainement `PUT /assign` + `PUT /start` que le mobile faisait
   * jusqu'ici. Meme etat final (`IN_PROGRESS`), un seul aller-retour — et
   * surtout, une seule ecriture.
   *
   * POURQUOI ATOMIQUE. Une escalade previent PLUSIEURS personnes du meme
   * niveau, simultanement, sur la meme panne. Deux d'entre elles appuieront tot
   * ou tard en meme temps. Avec deux `update` successifs, les deux
   * reussissaient et le second ECRASAIT le premier : le premier technicien,
   * deja en route, disparaissait de l'ordre sans que rien ne le signale.
   *
   * `updateMany` avec `acceptedByUserId: null` dans le WHERE fait de la prise
   * une course que la base arbitre. Le premier gagne ; le second est refuse, et
   * refuse EN NOMMANT celui qui a pris — c'est ce que le second a besoin de
   * savoir pour ne pas se deplacer pour rien.
   *
   * Le filtre societe de TenantPrisma est ajoute par-dessus (`updateMany` est
   * une operation filtree) : un ordre d'une autre usine reste introuvable, meme
   * en devinant son identifiant.
   */
  async accept(id: string, user: AuthUser) {
    const claimed = await this.prisma.repairOrder.updateMany({
      // Seulement un ordre qui ATTEND quelqu'un : sans ce filtre, accepter un
      // ordre RESOLU ou CLOS (jamais accepte, ferme par un admin) le
      // repassait IN_PROGRESS.
      where: { id, acceptedByUserId: null, status: { in: ['OPEN', 'REOPENED', 'ASSIGNED'] } },
      data: {
        acceptedByUserId: user.id,
        acceptedAt: new Date(),
        // `userId` reste renseigne : toutes les vues « mes interventions »
        // s'appuient dessus. Accepter EST desormais la seule facon d'y arriver.
        userId: user.id,
        status: 'IN_PROGRESS',
      },
    });

    if (claimed.count === 0) {
      const existing = await this.prisma.repairOrder.findFirst({
        where: { id },
        select: {
          id: true,
          acceptedAt: true,
          acceptedBy: { select: { id: true, name: true } },
        },
      });
      if (!existing) throw new NotFoundException("Cet ordre n'existe pas.");
      if (!existing.acceptedBy) {
        throw new ConflictException("Cette intervention n'attend plus de prise en charge.");
      }

      // Deja pris par soi-meme : le reseau du terrain fait perdre des reponses,
      // et un technicien qui reappuie ne commet aucune faute. Idempotent.
      if (existing.acceptedBy?.id === user.id) return this.findOne(id);

      throw new ConflictException(
        `${existing.acceptedBy?.name ?? 'Un autre technicien'} a deja pris cette intervention en charge.`,
      );
    }

    // Best effort : une trace d'escalade qui echoue ne doit pas empecher un
    // technicien de prendre une intervention.
    try {
      await this.escalationDelivery.acknowledge(id, user.id);
    } catch (err) {
      this.logger.warn(`Accuse d'escalade non enregistre (${id}): ${(err as Error).message}`);
    }

    this.logger.log(`[PRISE EN CHARGE] ${id.substring(0, 8)} → ${user.id.substring(0, 8)}`);
    await this.notifyUpdate(id);
    return this.findOne(id);
  }

  /** « Je ne peux pas intervenir » — voir `EscalationLadderService.decline`. */
  async decline(id: string, user: AuthUser) {
    const result = await this.ladder.decline(id, user);
    await this.notifyUpdate(id);
    return result;
  }

  /**
   * `actor` est l'utilisateur AUTHENTIFIE, jamais un champ du corps.
   *
   * L'etiquette d'apprentissage (`feedbackType`) nait ici, et sa valeur depend
   * entierement de qui l'a posee. Tant que `feedbackBy` arrivait dans le corps,
   * le client DECLARAIT sa propre paternite — une provenance qu'on ne pouvait
   * ni verifier ni contester. Elle vient desormais du jeton.
   */
  async resolve(id: string, actor: AuthUser, data: {
    // Contrat structure (v2)
    decision?: Decision;
    falseAlarmReason?: FalseAlarmReason;
    actionTaken?: ActionTakenCode;
    faultType?: FaultTypeCode;
    component?: ComponentCode;
    rootCause?: RootCauseCode;
    comment?: string;
    // Forme heritee (v1)
    report?: string;
    feedbackType?: string;
    feedbackSubcategory?: string;
    feedbackComment?: string;
    // Commun
    photos?: string[];
    audioUrl?: string;
  }) {
    const updateData: any = {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      // QUI a repare. Distinct de `acceptedBy` : un releve d'equipe est normal,
      // et c'est celui qui CLOT qui a vu la panne de ses yeux.
      resolvedByUserId: actor.id,
    }
    if (data.photos && data.photos.length > 0) updateData.reportImages = data.photos
    if (data.audioUrl) updateData.reportAudio = data.audioUrl

    if (data.decision) {
      // ---- Contrat structure -------------------------------------------------
      //
      // Le choix du technicien est desormais ECRIT TEL QUEL dans des colonnes
      // typees. Avant ce lot, l'action choisie dans une liste de six valeurs
      // etait concatenee en texte libre (`${action} — ${details}`) et la colonne
      // `actionTaken`, pourtant typee et presente depuis l'origine, restait vide
      // sur 100 % des lignes.
      updateData.feedbackType = feedbackTypeFor(data.decision, data.falseAlarmReason);

      // ---- AUCUN `null` SUR LES QUATRE CHAMPS STRUCTURES --------------------
      //
      // Un `null` ne dit pas s'il signifie « le technicien a regarde et ne sait
      // pas » ou « personne n'a repondu ». Pour un entrainement, la premiere est
      // une OBSERVATION et la seconde une DONNEE MANQUANTE : les confondre
      // revient a inventer des etiquettes.
      //
      // Le SERVEUR comble, et pas seulement l'ecran : un binaire mobile ancien,
      // ou un appel direct a l'API, ne doit pas pouvoir reintroduire de `null`.
      const vraiePanne = data.decision === 'TRUE_FAULT';
      updateData.actionTaken = vraiePanne ? data.actionTaken : NOT_APPLICABLE;
      updateData.feedbackSubcategory = vraiePanne ? (data.component ?? UNKNOWN) : NOT_APPLICABLE;
      updateData.rootCause = vraiePanne ? (data.rootCause ?? UNKNOWN) : NOT_APPLICABLE;
      // UN SEUL champ libre, et c'est celui que les ecrans lisent deja
      // (historique de pannes, detail mobile). `feedbackComment` faisait doublon
      // avec lui sans etre lu nulle part : les lignes neuves ne le remplissent
      // plus. Les anciennes le conservent.
      updateData.report = data.comment ?? null;
      updateData.feedbackBy = actor.id;
      updateData.feedbackAt = new Date();
      this.logger.log(
        `[ETIQUETTE ${LABEL_PROTOCOL_VERSION}] ${id.substring(0, 8)} → ${data.decision}` +
          `${data.falseAlarmReason ? ' / ' + data.falseAlarmReason : ''}` +
          `${data.faultType ? ' / ' + data.faultType : ''}` +
          `${data.component ? ' / ' + data.component : ''}`,
      );
    } else if (data.feedbackType) {
      // ---- Forme heritee — inchangee ----------------------------------------
      updateData.report = data.report;
      updateData.feedbackType = data.feedbackType;
      updateData.feedbackSubcategory = data.feedbackSubcategory || null;
      updateData.feedbackComment = data.feedbackComment || null;
      updateData.feedbackBy = actor.id;
      updateData.feedbackAt = new Date();
      this.logger.log(`[FEEDBACK] RepairOrder ${id.substring(0, 8)} → ${data.feedbackType}${data.feedbackSubcategory ? ' / ' + data.feedbackSubcategory : ''}`);
    }

    const repairOrder = await this.prisma.repairOrder.update({
      where: { id },
      data: updateData,
      include: { machine: true },
    });

    // L'etiquette doit rejoindre SA FENETRE — sans quoi elle reste inexploitable.
    if (data.decision) {
      await this.labelValidationWindow(repairOrder, actor, data);
    }

    // Enrichir la base de connaissances automatiquement
    await this.knowledgeBaseRecorder.recordResolution(repairOrder);

    await this.notifyUpdate(id);
    return repairOrder;
  }

  /**
   * Porte l'etiquette du technicien jusqu'a SA FENETRE CAPTEURS.
   *
   * POURQUOI CE MAILLON EXISTE. `RepairOrder.feedbackType` dit « c'etait une
   * vraie panne » sans dire DE QUELLES MESURES on parle : aucune fenetre, aucun
   * regime, aucune version de politique. Il est donc inexploitable pour un
   * entrainement. Seule `ValidationRequest` porte ce contexte, fige par un
   * declencheur SQL. L'etiquette doit l'y rejoindre, sinon elle ne vaut rien.
   *
   * LE LIEN PASSE PAR `eventId`, pas par `repairOrderId` : cette derniere
   * colonne existe, est `@unique`, et n'a jamais ete ecrite par personne. On la
   * renseigne ici au passage — le rapprochement cesse d'etre a refaire a chaque
   * lecture.
   *
   * PAS DE CONTROLE `ValidationTarget`. `answer()` renvoie 404 a qui n'est pas
   * destinataire ; ce serait deplace ici. La liste de destinataires sert a
   * ROUTER une question, pas a decider qui a le droit de repondre : celui qui
   * s'est deplace et a repare est mieux place que la liste. Le filtre societe de
   * TenantPrisma reste, lui, en vigueur.
   *
   * BEST EFFORT : une etiquette qui n'a pas pu s'ecrire ne doit pas annuler une
   * reparation deja faite.
   */
  private async labelValidationWindow(
    order: { id: string; eventId: string | null; machineId: string },
    actor: AuthUser,
    data: { decision?: Decision; falseAlarmReason?: FalseAlarmReason; faultType?: FaultTypeCode },
  ) {
    if (!data.decision) return;

    try {
      if (!order.eventId) {
        this.logger.warn(
          `[SANS FENETRE ML] Ordre ${order.id.substring(0, 8)} clos sans evenement d'origine : ` +
            `l'etiquette « ${data.decision} » ne peut etre rattachee a aucune mesure.`,
        );
        return;
      }

      const request = await this.prisma.validationRequest.findFirst({
        where: { eventId: order.eventId, kind: 'FAULT_REAL' },
        select: { id: true, status: true, label: true, labelSource: true },
      });

      if (!request) {
        // Cas attendu et documente : machine en `SHADOW` ou `sleepMode`, pour
        // lesquelles `onEpisodeTransition` sort avant d'ouvrir une question.
        // L'ordre se cloture normalement ; il n'y a simplement pas de ligne
        // d'apprentissage a produire.
        this.logger.warn(
          `[SANS FENETRE ML] Ordre ${order.id.substring(0, 8)} (machine ${order.machineId.substring(0, 8)}) : ` +
            `aucune demande de validation pour cet evenement. Etiquette « ${data.decision} » ` +
            `conservee sur l'ordre, mais AUCUNE ligne d'apprentissage ne sera produite.`,
        );
        return;
      }

      const attendu = validationLabelFor(data.decision);

      if (request.status !== 'PENDING') {
        // ON N'ECRASE RIEN. Une etiquette deja posee l'a ete par quelqu'un, a un
        // moment, dans un contexte donne. La remplacer effacerait precisement la
        // contradiction qu'on cherche a rendre visible.
        if (request.label && request.label !== attendu) {
          // LA CONTRADICTION DEVIENT UNE DONNEE, pas une ligne de journal.
          //
          // C'est le coeur de ce lot. Jusqu'ici la divergence partait dans un
          // `logger.warn` et nulle part ailleurs : invisible en SQL, donc
          // invisible a toute extraction. L'etiquette contredite entrait dans le
          // jeu d'entrainement comme une etiquette ordinaire, avec l'autorite
          // d'une donnee que personne ne pouvait remettre en cause.
          const contredit = feedbackTypeFor(data.decision, data.falseAlarmReason);
          await this.prisma.validationRequest.update({
            where: { id: request.id },
            // `label` N'EST PAS dans ce payload : la premiere reponse fait foi.
            data: { labelConflict: true, conflictingFeedbackType: contredit },
          });
          this.logger.warn(
            `[ETIQUETTES DIVERGENTES] validationRequestId=${request.id} · ` +
              `ancienne=${request.label} (source=${request.labelSource ?? 'inconnue'}) · ` +
              `nouvelle=${attendu}/${contredit} (source=intervention). ` +
              `L'ancienne est CONSERVEE ; le conflit est marque en base.`,
          );
        }
        return;
      }

      const updated = await this.prisma.validationRequest.update({
        where: { id: request.id },
        data: {
          status: 'ANSWERED',
          label: attendu,
          // Idem cote fenetre d'apprentissage : une valeur explicite, jamais
          // l'absence. `NotApplicable` sur une fausse alerte, `Unknown` si le
          // technicien a repondu sans pouvoir trancher.
          faultType: (data.decision === 'TRUE_FAULT'
            ? (data.faultType ?? UNKNOWN)
            : NOT_APPLICABLE) as any,
          // Relais d'affichage historique — le dashboard le lit encore.
          answer: attendu === 'REAL_FAULT' ? 'REAL' : 'FALSE_ALARM',
          answeredAt: new Date(),
          answeredByUserId: actor.id,
          // La colonne existait depuis l'origine sans jamais etre renseignee.
          repairOrderId: order.id,
          // Ce chemin EST le protocole v2 : decision explicite sans valeur par
          // defaut, vocabulaires fermes, fenetre affichee avant la question.
          labelSource: 'intervention',
          labelProtocolVersion: LABEL_PROTOCOL_VERSION,
        },
        include: {
          machine: { select: { name: true } },
          answeredBy: { select: { name: true } },
        },
      });

      // LE MEME EVENEMENT QUE LA FILE, PAS UN SECOND MECANISME.
      //
      // Le mobile ecoute deja `validation:answered` et retire la ligne de sa
      // file. Ce chemin-ci repondait a la question SANS l'emettre : le serveur
      // avait cloturee, le mobile gardait son tableau d'avant, et le bandeau
      // « question en attente » comptait une question deja repondue. Le
      // technicien etait alors pousse vers le chemin v1 — plus pauvre — pour
      // une question qu'il venait de trancher en v2.
      this.gateway.emitValidationAnswered(updated.companyId, {
        id: updated.id,
        label: updated.label,
        faultType: updated.faultType,
        answer: updated.answer,
        machine: updated.machine.name,
        answeredBy: updated.answeredBy?.name ?? null,
        metric: updated.metric,
        windowStart: updated.windowStart,
        windowEnd: updated.windowEnd,
      });

      this.logger.log(
        `[FENETRE ETIQUETEE] Demande ${request.id.substring(0, 8)} ← ordre ${order.id.substring(0, 8)} : ` +
          `${attendu}${data.faultType ? ' / ' + data.faultType : ''}`,
      );
    } catch (err) {
      this.logger.warn(
        `Etiquetage de la fenetre impossible (ordre ${order.id}) : ${(err as Error).message}`,
      );
    }
  }

  async close(id: string) {
    const order = await this.prisma.repairOrder.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
    await this.notifyUpdate(id);
    return order;
  }

  async findByStatus(
    status: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED',
    user?: AuthUser,
    companyId?: string,
    options: ListOptions = {},
  ) {
    return this.prisma.repairOrder.findMany({
      where: { status, ...this.companyScope(user, companyId), ...listFilter(options) },
      include: { machine: true, assignedTo: true },
      orderBy: { createdAt: 'desc' },
      ...listPage(options),
    });
  }

  /**
   * Ordres d'UNE machine — le niveau 2 de la vue groupee.
   *
   * `user` / `companyId` sont OPTIONNELS et n'etaient pas la : la methode
   * reposait sur le seul `TenantPrisma`. Correct pour un role tenant, mais un
   * SUPER_ADMIN n'est pas scope — le selecteur de societe du dashboard etait
   * donc ignore ici. Consequence concrete de la vue groupee : il voyait les
   * bons groupes, et pouvait deplier une machine hors de la societe
   * selectionnee.
   *
   * Les deux parametres restent facultatifs, donc les appelants existants
   * (dont `GET /repair-orders?machineId=`) gardent exactement leur
   * comportement tant qu'ils ne les passent pas.
   */
  async findByMachine(
    machineId: string,
    user?: AuthUser,
    companyId?: string,
    options: ListOptions = {},
  ) {
    return this.prisma.repairOrder.findMany({
      where: { machineId, ...this.companyScope(user, companyId), ...listFilter(options) },
      include: { assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
      ...listPage(options),
    });
  }

  /**
   * Vue groupee par machine — une ligne par machine, avec ses agregats.
   *
   * Le filtrage precede le groupement, et c'est ce qui donne son sens a la
   * recherche : chercher un texte de probleme fait remonter les MACHINES dont
   * les ordres correspondent. Ce n'est pas un traitement particulier, c'est la
   * consequence directe de l'ordre des operations.
   */
  async findGrouped(
    user: AuthUser,
    filters: GroupedOrdersFilters,
    companyId?: string,
  ): Promise<GroupedOrdersPage> {
    const scope = requireCompanyScope(user, companyId);
    return buildGroupedOrdersPage(this.rawPrisma, scope, filters);
  }
  async delete(id: string) {
    return this.prisma.repairOrder.delete({ where: { id } });
  }
  async getFeedbackStats(machineId?: string, user?: AuthUser, companyId?: string) {
    return this.feedbackStats.compute(machineId, user, companyId);
  }
}
