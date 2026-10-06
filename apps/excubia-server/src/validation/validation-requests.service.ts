import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { PushService } from './push.service';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import type { FaultType, SensorType, ValidationKind, ValidationLabel } from '@prisma/client';
import { QueueService } from '../queue/queue.service';

/**
 * Duree de vie d'une demande.
 *
 * 72 h et pas davantage : une reponse donnee six semaines apres les faits n'est
 * pas une reponse, c'est une reconstruction. Personne ne se souvient si le pic
 * de courant de mardi etait une vraie panne. Une file qui grossit sans fin
 * cesse par ailleurs d'etre consultee — et une file qu'on ne consulte plus ne
 * produit plus d'etiquettes.
 */
const REQUEST_TTL_MS = 72 * 3_600_000;

/** Reponses acceptees, par type de question. */
const ANSWERS: Record<ValidationKind, readonly string[]> = {
  FAULT_REAL: ['REAL', 'FALSE_ALARM'],
  STOP_REASON: ['BREAKDOWN', 'MAINTENANCE', 'SHIFT_END', 'OTHER'],
};

/** Ce que le mobile affiche. Le serveur envoie le texte, pas un code a traduire. */
const QUESTION: Record<ValidationKind, string> = {
  FAULT_REAL: 'Cette panne était-elle réelle ?',
  STOP_REASON: "Pourquoi la machine s'est-elle arrêtée ?",
};

/**
 * Politique de seuils ayant classe l'evenement.
 *
 * Constante tant que les seuils ne sont pas versionnes — mais ECRITE des
 * maintenant. Une etiquette dont on ignore sous quelle regle elle a ete posee
 * n'est plus interpretable le jour ou la regle change, et ce jour-la il est
 * trop tard pour l'ajouter retroactivement.
 */
const POLICY_VERSION = 'v1';

/**
 * Repli pour le mobile ACTUEL, qui n'envoie encore que `answer`.
 *
 * Deux boutons cote application, trois valeurs cote etiquette : la troisieme
 * (`PLANNED_MAINTENANCE`) n'est simplement pas productible tant que l'ecran
 * n'offre pas l'action. Retirable quand la version a trois boutons sera
 * deployee partout.
 */
const LEGACY_ANSWER_TO_LABEL: Record<string, ValidationLabel> = {
  REAL: 'REAL_FAULT',
  FALSE_ALARM: 'FALSE_ALARM',
};

/** Ce qu'un destinataire peut soumettre. Aucune cle d'instantane : c'est voulu. */
export interface AnswerInput {
  label?: ValidationLabel;
  faultType?: FaultType;
  /** Vocabulaire STOP_REASON, et repli du mobile actuel sur FAULT_REAL. */
  answer?: string;
  comment?: string;
}

export interface CreateRequestInput {
  kind: ValidationKind;
  machineId: string;
  companyId: string;
  metric: SensorType;
  windowStart: Date;
  /**
   * Bande PRECISE du classifieur : OVERCURRENT | ANOMALY | RED | ERROR.
   *
   * Jusqu'ici elle etait calculee puis jetee sur ce chemin — seul le `metric`
   * grossier survivait. « Le capteur de courant a alerte » ne dit pas de quelle
   * facon ; l'etiquette a besoin de le savoir.
   */
  detectedEventType: string;
  repairOrderId?: string | null;
  eventId?: string | null;
  /**
   * Destinataires imposes : les techniciens du niveau 1 de la regle
   * d'escalade. Vide ou absent = repli MachineTechnician, puis admins.
   */
  targetUserIds?: string[];
}

@Injectable()
export class ValidationRequestsService {
  private readonly logger = new Logger(ValidationRequestsService.name);

  constructor(
    // Client BRUT : la creation part du chemin MQTT, hors de toute requete HTTP
    // — il n'existe aucun contexte tenant a ce moment-la. Le scoping des
    // LECTURES est fait explicitement dans ce service, sur `companyId` ET sur
    // l'assignation.
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => EventsGateway))
    private readonly gateway: EventsGateway,
    private readonly push: PushService,
    private readonly queue: QueueService,
  ) {}

  /**
   * Expiration des demandes sans reponse, chaque heure.
   *
   * AVEC BullMQ : travail periodique UNIQUE pour tout le cluster — un `@Cron`
   * tournerait sur chaque replica. SANS : le `@Cron` ci-dessous, gate par
   * `queue.enabled`, fait le travail sur ce seul processus, comme avant.
   */
  async onModuleInit() {
    await this.queue.schedule('validation-expiry', () => this.expireStale(), { pattern: '0 0 * * * *' });
  }

  @Cron(CronExpression.EVERY_HOUR)
  async onExpireStaleTick() {
    if (this.queue.enabled) return;
    await this.expireStale();
  }

  // ==========================================================================
  // CREATION & ROUTAGE
  // ==========================================================================

  /**
   * Cree une demande et la route vers les techniciens ASSIGNES a la machine.
   *
   * Le routage passe par `MachineTechnician` — le binding existant. C'est la
   * seule table qui sait qui est reellement devant cette machine ; diffuser a
   * toute la societe ferait recevoir a chacun des questions sur des machines
   * qu'il ne voit pas, et une question qu'on ne peut pas trancher, on
   * l'ignore. Trois questions ignorees et plus personne n'ouvre la file.
   *
   * FALLBACK. Machine sans technicien assigne : la demande est CREEE quand
   * meme (`escalatedToAdmin = true`) et adressee aux administrateurs de la
   * societe. La supprimer perdrait le fait ; la laisser sans destinataire la
   * rendrait invisible. Le drapeau permet en plus de mesurer combien de
   * machines n'ont personne — c'est le vrai probleme a corriger.
   */
  async open(input: CreateRequestInput) {
    const targets = input.targetUserIds?.length
      ? { userIds: input.targetUserIds, escalated: false, reason: 'escalation-l1' }
      : await this.resolveTargets(input.machineId, input.companyId);

    // Regime a l'instant du snapshot.
    //
    // Lecture EXPLICITE, et non lecture de l'objet `machine` recu : sur le
    // chemin MQTT il ne porte que { id, companyId, name } (`resolveTarget`),
    // pas `status`. `findUniqueOrThrow` et non `findUnique` : la colonne est
    // NOT NULL, il n'existe donc aucun regime « inconnu » a representer, et
    // fabriquer un `OFF` de repli inventerait du contexte — precisement ce que
    // l'instantane interdit. Machine absente = anomalie franche, que la cle
    // etrangere refuserait de toute facon.
    const machineRow = await this.prisma.machine.findUniqueOrThrow({
      where: { id: input.machineId },
      select: { status: true },
    });

    try {
      const request = await this.prisma.validationRequest.create({
        data: {
          kind: input.kind,
          machineId: input.machineId,
          companyId: input.companyId,
          metric: input.metric,
          windowStart: input.windowStart,

          // ---- Instantane : fige ici, et plus jamais reecrit ----
          sensorId: null, // aucune entite Sensor a ce jour
          detectedEventType: input.detectedEventType,
          policyVersion: POLICY_VERSION,
          machineRegime: machineRow.status,
          // ------------------------------------------------------

          repairOrderId: input.repairOrderId ?? null,
          eventId: input.eventId ?? null,
          escalatedToAdmin: targets.escalated,
          expiresAt: new Date(Date.now() + REQUEST_TTL_MS),
          targets: {
            create: targets.userIds.map((userId) => ({
              userId,
              reason: targets.reason,
            })),
          },
        },
        include: { machine: { select: { id: true, name: true, matricule: true } } },
      });

      if (targets.escalated) {
        this.logger.warn(
          `Machine ${request.machine.name} sans technicien assigne — demande ${request.id} remontee a ${targets.userIds.length} administrateur(s)`,
        );
      }

      await this.deliver(request, targets.userIds);
      return request;
    } catch (err) {
      // P2002 : l'index partiel a refuse un SECOND episode ouvert pour ce
      // couple (machine, metrique). Cas normal apres un redemarrage en plein
      // episode — le registre en memoire est reparti de NORMAL et a cru rouvrir.
      // La question est deja posee : on rend celle-la plutot que d'echouer, et
      // le jeu d'etiquettes ne gagne pas un doublon fantome.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await this.prisma.validationRequest.findFirst({
          where: {
            machineId: input.machineId,
            metric: input.metric,
            windowEnd: null,
            status: 'PENDING',
          },
        });
        if (existing) {
          this.logger.warn(
            `Demande deja ouverte pour ${input.machineId}/${input.metric} — reutilisee (${existing.id})`,
          );
          return existing;
        }
      }
      throw err;
    }
  }

  /**
   * Ferme la fenetre d'une demande quand l'episode se termine.
   *
   * `windowEnd` est ce qui rend la reponse exploitable : « fausse alerte » sur
   * un intervalle borne est une etiquette, sur un instant c'en est une moins
   * bonne. La demande reste ouverte — la question ne perd pas son sens parce
   * que la machine est repartie.
   */
  async closeWindow(machineId: string, metric: SensorType, endedAt: Date) {
    const { count } = await this.prisma.validationRequest.updateMany({
      where: { machineId, metric, windowEnd: null, status: 'PENDING' },
      data: { windowEnd: endedAt },
    });
    return count;
  }

  /** Techniciens assignes, ou administrateurs a defaut. */
  private async resolveTargets(machineId: string, companyId: string) {
    const assigned = await this.prisma.machineTechnician.findMany({
      where: { machineId, technician: { isActive: true } },
      select: { userId: true },
    });
    if (assigned.length > 0) {
      return { userIds: assigned.map((a) => a.userId), escalated: false, reason: 'assigned' };
    }

    // Aucun technicien : on remonte a ceux qui peuvent y remedier. Le filtre
    // porte sur la PERMISSION et non sur un nom de role — depuis RBAC v2, un
    // role personnalise peut parfaitement porter `machine:assign-technician`.
    const admins = await this.prisma.user.findMany({
      where: {
        companyId,
        isActive: true,
        roleRef: { permissions: { has: 'machine:assign-technician' } },
      },
      select: { id: true },
    });
    return { userIds: admins.map((a) => a.id), escalated: true, reason: 'admin-fallback' };
  }

  // ==========================================================================
  // LIVRAISON — deux canaux, un seul evenement
  // ==========================================================================

  /**
   * Temps reel : WebSocket + push.
   *
   * AUCUN des deux n'est le canal de verite. Le socket ne porte que si l'app
   * est ouverte ; le push se perd (telephone eteint, notifications refusees,
   * economie de batterie). La verite est la file `PENDING` en base, relue a
   * chaque ouverture de l'application — ces deux canaux ne font qu'eviter
   * l'attente.
   *
   * L'emission WS passe par la room SOCIETE : le cloisonnement tenant reste
   * celui du lot de durcissement, et le ciblage par technicien est applique
   * cote client a partir de `targetUserIds` — ainsi qu'a la LECTURE de la file,
   * qui est ce qui fait foi.
   */
  private async deliver(
    request: { id: string; kind: ValidationKind; companyId: string; machine: { name: string; matricule: string } },
    userIds: string[],
  ) {
    const payload = {
      id: request.id,
      kind: request.kind,
      question: QUESTION[request.kind],
      machine: request.machine.name,
      matricule: request.machine.matricule,
      targetUserIds: userIds,
    };
    this.gateway.emitValidationRequest(request.companyId, payload);

    await this.push.send(userIds, {
      title: `${request.machine.name} — ${QUESTION[request.kind]}`,
      body: 'Ouvrez Excubia pour répondre.',
      data: { validationRequestId: request.id },
    });
  }

  // ==========================================================================
  // LECTURE — la file, source de verite
  // ==========================================================================

  /**
   * La file du technicien : ses demandes en attente.
   *
   * DEUX filtres, tous deux necessaires :
   *   - `companyId` : isolation tenant ;
   *   - `targets.some(userId)` : assignation.
   *
   * Le second seul suffirait en theorie — on ne cible que des membres de la
   * societe. Il est double parce que la these « en theorie » a deja echoue
   * trois fois dans ce projet. Un filtre qui depend d'un invariant tenu
   * ailleurs est un filtre qu'on perdra le jour ou l'invariant bougera.
   */
  async myQueue(user: AuthUser, opts: { pending?: boolean } = {}) {
    return this.prisma.validationRequest.findMany({
      where: {
        ...(user.companyId ? { companyId: user.companyId } : {}),
        targets: { some: { userId: user.id } },
        ...(opts.pending === false ? {} : { status: 'PENDING' }),
        // ---- LA FILE NE MONTRE QUE CE QU'ELLE SEULE PEUT TRAITER ------------
        //
        // Une demande dont l'evenement porte deja un ordre de reparation sera
        // etiquetee par l'INTERVENTION (v2) : decision explicite, `faultType`,
        // action, et rattachement a l'ordre. La montrer ici pousserait le
        // technicien vers le chemin v1 — un tap, aucune nature, aucune action —
        // pour une question qu'il va de toute facon trancher en ouvrant son
        // ticket. Deux etiquettes de qualites differentes finiraient melangees
        // dans la meme colonne, sans que rien ne signale laquelle vaut quoi.
        //
        // FILTRE, PAS SUPPRESSION. La ligne existe toujours, reste repondable
        // par l'API, et reapparait dans `findAllForCompany` pour le dashboard.
        // Ce qui disparait, c'est la SOLLICITATION.
        //
        // Le lien passe par `eventId` et non `repairOrderId` : cette derniere
        // n'est ecrite qu'AU MOMENT de l'etiquetage, donc nulle tant que la
        // question est en attente — exactement le moment ou le filtre doit
        // mordre.
        //
        // Le `OR` est necessaire : un filtre de relation sur `event` exclurait
        // les lignes a `eventId` nul, qui sont precisement les demandes
        // legitimes de la file (arrets sans evenement, STOP_REASON).
        OR: [{ eventId: null }, { event: { is: { ticket: { is: null } } } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        machine: { select: { id: true, name: true, matricule: true, zone: true } },
        repairOrder: { select: { id: true, description: true, priority: true } },
      },
    });
  }

  /** Vue société — pour le dashboard, pas pour le mobile. */
  async findAllForCompany(user: AuthUser, companyId?: string) {
    const scope =
      user.role === 'SUPER_ADMIN' ? (companyId ? { companyId } : {}) : { companyId: user.companyId! };
    return this.prisma.validationRequest.findMany({
      where: scope,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        machine: { select: { id: true, name: true, matricule: true } },
        answeredBy: { select: { id: true, name: true } },
        targets: { select: { userId: true, reason: true } },
      },
    });
  }

  // ==========================================================================
  // REPONSE
  // ==========================================================================

  /**
   * Enregistre la reponse d'un destinataire.
   *
   * N'importe lequel des destinataires repond POUR TOUS : deux techniciens
   * assignes a la meme machine ont vu le meme fait, et faire repondre les deux
   * transformerait une question en corvee. La demande quitte donc la file de
   * chacun.
   */
  async answer(id: string, body: AnswerInput, user: AuthUser) {
    const request = await this.prisma.validationRequest.findUnique({
      where: { id },
      include: { targets: { select: { userId: true } } },
    });
    // 404 et non 403 : une demande d'une autre societe, ou adressee a
    // quelqu'un d'autre, doit etre indiscernable d'une demande inexistante.
    if (!request) throw new NotFoundException('Demande introuvable');
    if (user.role !== 'SUPER_ADMIN' && request.companyId !== user.companyId) {
      throw new NotFoundException('Demande introuvable');
    }
    if (!request.targets.some((t) => t.userId === user.id)) {
      throw new NotFoundException('Demande introuvable');
    }

    if (request.status !== 'PENDING') {
      throw new ForbiddenException(
        request.status === 'ANSWERED'
          ? 'Cette demande a déjà reçu une réponse.'
          : 'Cette demande a expiré.',
      );
    }
    // ---- Resolution de l'etiquette, par type de question --------------------
    //
    // FAULT_REAL porte l'etiquette ML (`label`) ; STOP_REASON garde son
    // vocabulaire propre dans `answer`, qui n'a rien a voir avec elle.
    let label: ValidationLabel | null = null;
    let legacyAnswer: string;

    if (request.kind === 'FAULT_REAL') {
      // `label` fait foi. A defaut, le mobile actuel n'envoie que `answer`.
      const resolved =
        body.label ?? (body.answer ? LEGACY_ANSWER_TO_LABEL[body.answer] : undefined);
      if (!resolved) {
        throw new BadRequestException(
          'Étiquette manquante ou invalide. Attendu : REAL_FAULT | FALSE_ALARM | PLANNED_MAINTENANCE',
        );
      }
      label = resolved;
      // Relais d'affichage : le dashboard et la trame socket lisent encore
      // `answer`. Le laisser vide viderait l'ecran a chaque panne repondue.
      // Retirable a la bascule du mobile.
      legacyAnswer = body.answer ?? (label === 'REAL_FAULT' ? 'REAL' : label);
    } else {
      if (!body.answer || !ANSWERS[request.kind].includes(body.answer)) {
        throw new BadRequestException(
          `Réponse « ${body.answer ?? ''} » invalide. Attendu : ${ANSWERS[request.kind].join(' | ')}`,
        );
      }
      legacyAnswer = body.answer;
    }

    // ---- Ecriture par LISTE BLANCHE litterale ------------------------------
    //
    // Le corps de requete n'est JAMAIS repandu ici. Aucune colonne
    // d'instantane ne peut etre atteinte, meme si le schema Joi changeait un
    // jour — et le declencheur en base refuserait de toute facon.
    const updated = await this.prisma.validationRequest.update({
      where: { id },
      data: {
        status: 'ANSWERED',
        label,
        faultType: body.faultType ?? null,
        answer: legacyAnswer,
        comment: body.comment?.trim() || null,
        answeredAt: new Date(),
        answeredByUserId: user.id,
        // ---- Tracabilite -----------------------------------------------------
        //
        // Ce chemin reste en `v1` et le restera : c'est le protocole d'origine —
        // une question, un tap, aucun `faultType` (le mobile n'a pas de chemin
        // pour l'envoyer ici). Le marquer ainsi n'est pas un jugement sur sa
        // valeur : il couvre les fenetres SANS ordre de reparation, que
        // l'intervention ne peut pas atteindre. Mais une extraction doit pouvoir
        // les distinguer, parce qu'elles ne portent pas la meme information.
        labelSource: 'queue',
        labelProtocolVersion: 'v1',
      },
      include: {
        machine: { select: { id: true, name: true, matricule: true } },
        answeredBy: { select: { id: true, name: true } },
      },
    });

    // Le web se met a jour sans rechargement : la reponse du terrain est
    // exactement ce que l'ecran de supervision attend.
    this.gateway.emitValidationAnswered(updated.companyId, {
      id: updated.id,
      label: updated.label,
      faultType: updated.faultType,
      // Conserve tant que le dashboard et le mobile le lisent.
      answer: updated.answer,
      machine: updated.machine.name,
      answeredBy: updated.answeredBy?.name ?? null,
      metric: updated.metric,
      windowStart: updated.windowStart,
      windowEnd: updated.windowEnd,
    });
    return updated;
  }

  // ==========================================================================
  // EXPIRATION
  // ==========================================================================

  /**
   * Passe en EXPIRED ce qui n'a pas trouve de reponse.
   *
   * Ces lignes sont CONSERVEES, pas supprimees : « personne n'a repondu » est
   * une information — elle dit quelles machines n'ont pas d'interlocuteur, et
   * combien d'etiquettes on perd. Les effacer donnerait l'illusion d'un
   * systeme qui repond toujours.
   */
  async expireStale() {
    const { count } = await this.prisma.validationRequest.updateMany({
      where: { status: 'PENDING', expiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
    if (count > 0) this.logger.log(`${count} demande(s) de validation expiree(s) sans reponse`);
  }
}
