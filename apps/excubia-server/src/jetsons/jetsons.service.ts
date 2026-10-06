import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { resolveCompanyFilter, resolveTargetCompany } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import { withDerivedStatus } from './jetson-status';
import { JETSON_COMMANDS, type JetsonCommand } from './jetson-command';
import { DetectedDevicesRegistry } from './detected-devices.registry';
import { JetsonRegistryService } from './jetson-registry.service';
import { LivenessRegistry } from '../common/liveness-registry';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';
import { MachineUpdateBroadcaster } from '../mqtt-gateway/machine-update-broadcaster';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { onAnyNetwork } from './same-network';

const JETSON_VIEW = {
  machine: { select: { id: true, name: true, zone: true, companyId: true } },
  company: { select: { id: true, name: true, slug: true } },
  heartbeat: { select: { status: true, lastSeenAt: true, uptimeSeconds: true, cpuTempC: true } },
} as const;

/**
 * Gestion de la flotte de boitiers edge.
 *
 * Deux operations distinctes, volontairement :
 *   - ALLOCATION (`allocate`) : a quelle usine le boitier appartient. Reservee
 *     au SUPER_ADMIN — c'est un mouvement de materiel entre clients.
 *   - BINDING (`bind` / `unbind`) : quelle machine il surveille. A la main de
 *     l'admin de l'usine, qui deplace ses propres boitiers entre ses propres
 *     machines sans passer par la plateforme.
 *
 * Les separer est ce qui rend le deplacement intra-usine autonome. Les
 * confondre aurait fait remonter chaque changement de machine au SUPER_ADMIN.
 */
@Injectable()
export class JetsonsService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    // Client BRUT pour les verifications d'integrite : il faut pouvoir
    // consulter un boitier NON ALLOUE (companyId null), que le scoping tenant
    // masquerait par construction.
    private rawPrisma: PrismaService,
    private readonly detected: DetectedDevicesRegistry,
    private readonly liveness: LivenessRegistry,
    // Declarer, lier, delier ou supprimer un boitier change ce que
    // l'ingestion MQTT resout pour son matricule.
    private readonly targets: IngestTargetCache,
    // L'ingestion ne re-diffuse plus la machine a chaque trame : lier ou
    // delier un boitier diffuse lui-meme la machine concernee.
    private readonly broadcaster: MachineUpdateBroadcaster,
    // Creation d'une ligne a partir d'un detecte — partagee avec l'enrolement.
    private readonly registry: JetsonRegistryService,
    // Un boitier qui entre dans la flotte d'une societe doit apparaitre chez
    // ses admins sans rechargement — voir `announce`.
    private readonly gateway: EventsGateway,
  ) {}

  /**
   * Inventaire.
   *
   * Un CLIENT_ADMIN ne voit que les boitiers alloues a sa societe — le pool
   * plateforme ne le regarde pas. Le SUPER_ADMIN voit toute la flotte ; le
   * selecteur de societe restreint aux boitiers de cette societe PLUS le pool
   * UNALLOCATED : un boitier fraichement enrole n'appartient a personne, et
   * c'est precisement celui qu'on vient chercher ici pour l'adopter. Le
   * filtrer avec la societe le rendait invisible des que le selecteur etait
   * positionne — c'est-a-dire presque toujours.
   */
  async findAll(user: AuthUser, companyId?: string) {
    let scope: Record<string, unknown>;
    if (user.role !== 'SUPER_ADMIN') {
      scope = { companyId: user.companyId };
    } else {
      const filter = resolveCompanyFilter(user, companyId);
      scope = 'companyId' in filter ? { OR: [filter, { companyId: null }] } : {};
    }

    const jetsons = await this.rawPrisma.jetson.findMany({
      where: scope,
      include: JETSON_VIEW,
      orderBy: [{ companyId: 'asc' }, { label: 'asc' }],
    });
    // Seuil adapté à CHAQUE boîtier — la Flotte et le cron lisent le même.
    return jetsons.map((j) => withDerivedStatus(j, this.liveness.thresholdFor(j.id)));
  }

  async findOne(id: string, user: AuthUser) {
    const jetson = await this.rawPrisma.jetson.findUnique({ where: { id }, include: JETSON_VIEW });
    if (!jetson) throw new NotFoundException('Boitier introuvable');
    // Un CLIENT_ADMIN ne peut pas atteindre un boitier hors de sa societe,
    // meme en devinant son identifiant : 404, comme s'il n'existait pas.
    if (user.role !== 'SUPER_ADMIN' && jetson.companyId !== user.companyId) {
      throw new NotFoundException('Boitier introuvable');
    }
    return withDerivedStatus(jetson, this.liveness.thresholdFor(jetson.id));
  }

  /**
   * Declare un boitier avant sa mise en service.
   *
   * Deux cas, selon qui possede deja l'identite :
   *   - matricule ABSENT : le serveur le genere — c'est CETTE chaine qu'on
   *     flashe/colle ensuite sur l'appareil (flux Excubia-first) ;
   *   - matricule FOURNI : l'appareil le porte deja (flashe ailleurs, ou
   *     simulateur pre-configure) et on cree l'enregistrement qui le matche.
   *
   * Dans les deux cas le boitier nait dans le pool plateforme (`companyId`
   * null, sauf allocation immediate) — l'allocation reste une decision separee.
   */
  async create(data: { label?: string; companyId?: string | null; matricule?: string | null }) {
    const matricule = data.matricule?.trim() || undefined;

    if (matricule) {
      const existing = await this.rawPrisma.jetson.findUnique({ where: { matricule } });
      if (existing) {
        // Le declarer une seconde fois creerait exactement le doublon que ce
        // champ sert a eviter. S'il est deja la, la suite c'est l'adoption.
        throw new ConflictException(
          `Ce matricule est deja dans la flotte (${existing.label ?? 'sans nom'}, ` +
            `${existing.companyId ? 'alloue' : 'non alloue'}) — adoptez-le depuis la table au lieu de le redeclarer`,
        );
      }
    }

    const jetson = await this.rawPrisma.jetson.create({
      data: {
        label: data.label?.trim() || null,
        companyId: data.companyId ?? null,
        // `undefined` laisse Prisma generer l'UUID par defaut.
        ...(matricule ? { matricule } : {}),
        source: 'manual',
      },
      include: JETSON_VIEW,
    });
    await this.targets.invalidateAll();
    return this.announce(withDerivedStatus(jetson, this.liveness.thresholdFor(jetson.id)));
  }

  /**
   * Modifie les METADONNEES d'un boitier. Aujourd'hui : son libelle.
   *
   * Le matricule n'est PAS modifiable ici, et ce n'est pas un oubli. C'est
   * l'identite que l'appareil emet : le changer en base ne changerait rien
   * cote device, qui continuerait de publier l'ancien. On obtiendrait un
   * enregistrement que plus aucun appareil ne matche, et un appareil vivant
   * redevenu inconnu — exactement l'orphelin que le flux d'adoption elimine.
   * Il se fixe donc a la declaration ou a l'adoption, et jamais apres.
   *
   * Un CLIENT_ADMIN peut renommer les boitiers de SA societe : c'est du
   * confort d'inventaire, pas un mouvement de materiel.
   */
  async update(id: string, data: { label?: string | null }, user: AuthUser) {
    const jetson = await this.findOwnedJetson(id, user);

    const label =
      data.label === undefined ? undefined : data.label?.trim() ? data.label.trim() : null;

    const updated = await this.rawPrisma.jetson.update({
      where: { id: jetson.id },
      data: { ...(label !== undefined ? { label } : {}) },
      include: JETSON_VIEW,
    });
    return withDerivedStatus(updated, this.liveness.thresholdFor(updated.id));
  }

  /**
   * Capteurs de ce boitier — LECTURE SEULE.
   *
   * Deux sources qu'il faut distinguer, parce qu'un ecart entre elles est un
   * diagnostic :
   *   - DECLARES : ce que l'appareil annonce a l'enrolement (`raw.sensors`) ;
   *   - OBSERVES : ce qu'il publie vraiment, lu dans la telemetrie.
   * Un capteur declare mais jamais observe, c'est un cable debranche.
   *
   * Les observes sont bornes a l'affectation EN COURS : les evenements
   * appartiennent a la machine, et sans cette borne on attribuerait a ce
   * boitier ce qu'un precedent avait mesure.
   *
   * On ne configure rien ici : un vrai appareil produit ses propres donnees.
   * Regler ses capteurs depuis Excubia serait une commande device — canal qui
   * n'existe pas — et pour un boitier simule cela appartient au simulateur.
   */
  async sensors(id: string, user: AuthUser) {
    const jetson = await this.findOwnedJetson(id, user);

    const raw = jetson.raw as { sensors?: unknown } | null;
    const declared = Array.isArray(raw?.sensors) ? raw!.sensors.map(String) : [];

    if (!jetson.machineId) return { declared, observed: [], since: null };

    const assignment = await this.rawPrisma.jetsonAssignment.findFirst({
      where: { jetsonId: jetson.id, machineId: jetson.machineId, unboundAt: null },
      orderBy: { boundAt: 'desc' },
      select: { boundAt: true },
    });
    const since = assignment?.boundAt ?? null;

    const rows = await this.rawPrisma.event.groupBy({
      by: ['sensorType'],
      where: {
        machineId: jetson.machineId,
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      _count: { _all: true },
      _max: { createdAt: true },
    });

    const observed = rows
      .map((r) => ({
        type: String(r.sensorType),
        count: r._count._all,
        lastAt: r._max.createdAt,
      }))
      .sort((a, b) => b.count - a.count);

    return { declared, observed, since };
  }

  /** Boitiers vus sur le reseau mais pas encore configures — en memoire. */
  listDetected() {
    return this.detected.list();
  }

  /**
   * Detectes que l'admin d'une usine peut voir : ceux qui partagent un reseau
   * avec lui — l'adresse de son navigateur, ou celle d'un boitier deja dans
   * sa flotte. Un detecte n'appartient a personne ; le reseau est ce qui
   * rattache l'appareil a l'usine ou il est branche.
   *
   * Le code d'appairage est retire : il sert a prouver la presence physique
   * a qui ne voit PAS l'appareil, ce n'est pas le cas ici.
   */
  async listNearbyDetected(user: AuthUser, requestIp: string | null) {
    const references = [requestIp, ...(await this.companyIps(user.companyId))];
    return (await this.detected.list())
      .filter((d) => onAnyNetwork([d.sourceIp, d.ip], references))
      .map(({ pairingCode: _code, sourceIp: _source, ...visible }) => visible);
  }

  /**
   * Adoption par l'admin d'usine, dans SA societe. Meme regle de visibilite
   * que `listNearbyDetected` : un matricule hors de son reseau repond 404,
   * comme s'il n'existait pas.
   */
  async adoptNearby(matricule: string, label: string | undefined, user: AuthUser, requestIp: string | null) {
    if (!user.companyId) throw new BadRequestException('Aucune societe rattachee a ce compte');
    const visible = await this.listNearbyDetected(user, requestIp);
    if (!visible.some((d) => d.matricule === matricule)) {
      throw new NotFoundException('Boitier detecte introuvable sur votre reseau');
    }
    const created = await this.registry.adoptDetected(matricule, { label, companyId: user.companyId });
    this.gateway.emitDetectedChanged();
    return this.announce(await this.viewOf(created.id));
  }

  /** Adresses connues des boitiers de la societe. */
  private async companyIps(companyId: string | null | undefined): Promise<string[]> {
    if (!companyId) return [];
    const rows = await this.rawPrisma.jetson.findMany({
      where: { companyId, lastKnownIp: { not: null } },
      select: { lastKnownIp: true },
    });
    return rows.map((r) => r.lastKnownIp!);
  }

  /**
   * ADOPTION : un boitier detecte devient un boitier de la flotte.
   *
   * Un appareil n'entre en base que par une decision : cette adoption, la
   * reclamation par code (`claim`) ou l'enrolement avec le jeton d'une
   * societe. Les trois passent par `JetsonRegistryService.adoptDetected` ;
   * aucune ligne orpheline ne peut apparaitre toute seule.
   *
   * L'allocation peut se faire dans le meme geste (`companyId`) ou plus tard :
   * adopter, c'est reconnaitre l'appareil ; l'allouer, c'est lui donner un
   * proprietaire. Les separer permet d'accepter un boitier avant de savoir a
   * quelle usine il ira.
   */
  async adopt(matricule: string, data: { label?: string; companyId?: string | null }) {
    const created = await this.registry.adoptDetected(matricule, data);
    this.gateway.emitDetectedChanged();
    return this.announce(await this.viewOf(created.id));
  }

  /**
   * RECLAMATION par code d'appairage : l'admin d'une usine saisit le code
   * qu'affiche l'appareil, depuis l'onglet boitier d'une machine.
   *
   * Adopte, alloue a la societe de la machine et lie, en un seul geste. Le
   * code prouve qu'on a l'appareil sous les yeux — c'est ce qui permet de
   * ne pas passer par le SUPER_ADMIN, qui seul voit la liste des detectes.
   *
   * Ordre des verifications : la machine d'abord. Un code valide ne doit
   * rien adopter si la cible est refusee, sinon l'appareil quitterait les
   * detectes pour une societe qui ne pourra pas s'en servir.
   */
  async claim(code: string, machineId: string, user: AuthUser) {
    const machine = await this.rawPrisma.machine.findUnique({
      where: { id: machineId },
      select: { id: true, companyId: true },
    });
    const allowed =
      machine && (user.role === 'SUPER_ADMIN' || machine.companyId === user.companyId);
    if (!machine || !allowed) {
      // Meme message que `bind` : rien ne renseigne sur le parc d'autrui.
      throw new BadRequestException('Machine inconnue dans votre societe');
    }

    const occupant = await this.rawPrisma.jetson.findUnique({ where: { machineId } });
    if (occupant) {
      throw new ConflictException(
        `Machine deja surveillee par le boitier ${occupant.label ?? occupant.matricule}`,
      );
    }

    const device = await this.detected.findByCode(code);
    if (!device) {
      throw new NotFoundException(
        "Code d'appairage inconnu ou expire — verifiez qu'il est allume et relisez le code affiche",
      );
    }

    const created = await this.registry.adoptDetected(device.matricule, {
      companyId: machine.companyId,
    });
    this.gateway.emitDetectedChanged();
    return this.bind(created.id, machineId, user);
  }

  /**
   * Jeton d'enrolement de la societe : configure sur un boitier, il le fait
   * entrer directement dans la flotte de cette societe a son demarrage, sans
   * passer par les detectes.
   */
  async enrollmentToken(user: AuthUser, companyId?: string) {
    const target = resolveTargetCompany(user, companyId);
    const company = await this.rawPrisma.company.findUnique({
      where: { id: target },
      select: { id: true, enrollmentToken: true },
    });
    if (!company) throw new NotFoundException('Societe introuvable');
    return { companyId: company.id, enrollmentToken: company.enrollmentToken };
  }

  private async viewOf(id: string) {
    const jetson = await this.rawPrisma.jetson.findUniqueOrThrow({ where: { id }, include: JETSON_VIEW });
    return withDerivedStatus(jetson, this.liveness.thresholdFor(jetson.id));
  }

  /**
   * Deplacement usine -> usine (SUPER_ADMIN).
   *
   * Interdit tant que le boitier est lie a une machine : le transferer sans
   * detacher laisserait une machine surveillee par un appareil appartenant a
   * une autre societe — exactement la frontiere que tout le reste protege.
   */
  async allocate(id: string, companyId: string | null) {
    const jetson = await this.rawPrisma.jetson.findUnique({ where: { id } });
    if (!jetson) throw new NotFoundException('Boitier introuvable');

    if (jetson.machineId) {
      throw new ConflictException(
        'Boitier encore lie a une machine — detachez-le avant de le transferer',
      );
    }

    if (companyId) {
      const company = await this.rawPrisma.company.findUnique({ where: { id: companyId } });
      if (!company) throw new BadRequestException(`Societe ${companyId} introuvable`);
    }

    const updated = await this.rawPrisma.jetson.update({
      where: { id },
      data: { companyId },
      include: JETSON_VIEW,
    });
    return this.announce(withDerivedStatus(updated, this.liveness.thresholdFor(updated.id)));
  }

  /**
   * Le boitier vient d'entrer dans la flotte d'une societe (adoption,
   * declaration ou allocation par le SUPER_ADMIN).
   *
   * Sans cela, l'admin de la societe ne le voyait qu'au rechargement : la
   * seule presence « en ligne » avait ete emise quand le boitier etait encore
   * dans le pool, donc vers la room plateforme seule, et un boitier deja en
   * ligne ne repasse pas de front. Le front relit la Flotte a la reception
   * d'un identifiant inconnu — comme pour l'enrolement par jeton.
   */
  private announce<T extends {
    id: string;
    matricule: string;
    companyId: string | null;
    online: boolean;
    lastHeartbeatAt: Date | null;
    lastSeenAt: Date | null;
  }>(view: T): T {
    if (view.companyId) {
      const lastSignal = Math.max(view.lastHeartbeatAt?.getTime() ?? 0, view.lastSeenAt?.getTime() ?? 0);
      this.gateway.emitJetsonPresence(view.companyId, {
        id: view.id,
        matricule: view.matricule,
        online: view.online,
        lastSignalAt: lastSignal > 0 ? new Date(lastSignal).toISOString() : null,
      });
    }
    return view;
  }

  /**
   * Affecte le boitier a une machine.
   *
   * Trois invariants, verifies dans cet ordre :
   *   1. le boitier est alloue a une societe (sinon il n'appartient a personne) ;
   *   2. la machine est de CETTE societe — l'integrite intra-tenant ;
   *   3. la machine est libre — une machine ne peut avoir qu'un boitier.
   */
  async bind(id: string, machineId: string, user: AuthUser) {
    const jetson = await this.findOwnedJetson(id, user);

    if (!jetson.companyId) {
      throw new BadRequestException(
        "Boitier non alloue a une societe — allouez-le avant de l'affecter",
      );
    }

    const machine = await this.rawPrisma.machine.findUnique({
      where: { id: machineId },
      select: { id: true, name: true, companyId: true },
    });
    if (!machine || machine.companyId !== jetson.companyId) {
      // Message identique qu'elle n'existe pas ou qu'elle soit ailleurs :
      // rien ne doit renseigner sur le parc d'une autre societe.
      throw new BadRequestException('Machine inconnue dans la societe de ce boitier');
    }

    const occupant = await this.rawPrisma.jetson.findUnique({ where: { machineId } });
    if (occupant && occupant.id !== id) {
      throw new ConflictException(
        `Machine deja surveillee par le boitier ${occupant.label ?? occupant.matricule}`,
      );
    }

    // Historique : on ferme toute affectation restee ouverte, puis on en
    // ouvre une nouvelle. Ecrit dans la MEME transaction que le binding —
    // sinon un echec entre les deux laisserait un historique qui contredit
    // l'etat courant.
    const [, , updated] = await this.rawPrisma.$transaction([
      this.rawPrisma.jetsonAssignment.updateMany({
        where: { jetsonId: id, unboundAt: null },
        data: { unboundAt: new Date() },
      }),
      this.rawPrisma.jetsonAssignment.create({
        data: { jetsonId: id, machineId, companyId: jetson.companyId },
      }),
      this.rawPrisma.jetson.update({
        where: { id },
        data: { machineId },
        include: JETSON_VIEW,
      }),
    ]);
    await this.targets.invalidateAll();
    // La machine gagne un boitier ; celle qu'il surveillait avant, s'il y en
    // avait une, le perd. Les deux ecrans doivent le voir.
    await this.broadcaster.broadcast(machineId);
    if (jetson.machineId && jetson.machineId !== machineId) {
      await this.broadcaster.broadcast(jetson.machineId);
    }
    return withDerivedStatus(updated, this.liveness.thresholdFor(updated.id));
  }

  /**
   * Ou ce boitier a-t-il ete branche, et quand.
   *
   * L'etat courant ne garde que la derniere affectation : sans cet historique,
   * « qu'est-ce que ce boitier surveillait en mars ? » est sans reponse.
   */
  async history(id: string, user: AuthUser) {
    await this.findOne(id, user); // 404 hors societe, avant toute lecture
    return this.rawPrisma.jetsonAssignment.findMany({
      where: { jetsonId: id },
      include: {
        machine: { select: { id: true, name: true, zone: true } },
        company: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { boundAt: 'desc' },
    });
  }

  /**
   * Detache le boitier.
   *
   * La machine et tout son historique — events, ordres de reparation,
   * heartbeats passes — restent intacts : on retire un capteur, on n'efface
   * pas ce qu'il a mesure. Le boitier redevient AVAILABLE dans sa societe.
   */
  async unbind(id: string, user: AuthUser) {
    const jetson = await this.findOwnedJetson(id, user);
    if (!jetson.machineId) return this.findOne(id, user);

    const [, updated] = await this.rawPrisma.$transaction([
      this.rawPrisma.jetsonAssignment.updateMany({
        where: { jetsonId: id, unboundAt: null },
        data: { unboundAt: new Date() },
      }),
      this.rawPrisma.jetson.update({
        where: { id },
        data: { machineId: null },
        include: JETSON_VIEW,
      }),
    ]);
    await this.targets.invalidateAll();
    await this.broadcaster.broadcast(jetson.machineId);
    return withDerivedStatus(updated, this.liveness.thresholdFor(updated.id));
  }

  /**
   * Commande envoyee au boitier.
   *
   * STUB — il n'existe aujourd'hui AUCUN canal sortant : le gateway MQTT ne
   * fait que souscrire, il ne publie jamais. Cette methode valide donc les
   * droits et la cible, puis retourne un accuse explicite indiquant que la
   * commande n'a ete transmise a personne. Aucune donnee inventee.
   *
   * TODO(lot edge) : publier sur `excubia/jetsons/{matricule}/command` et
   * implementer la souscription cote edge.
   */
  async sendCommand(id: string, command: JetsonCommand, user: AuthUser) {
    if (!JETSON_COMMANDS.includes(command)) {
      throw new BadRequestException(`Commande inconnue: ${command}`);
    }
    const jetson = await this.findOwnedJetson(id, user);
    return {
      delivered: false,
      command,
      matricule: jetson.matricule,
      reason: 'NO_DEVICE_CHANNEL',
      detail:
        "Le canal de commande vers les boitiers n'est pas encore implemente " +
        "(le gateway MQTT ne publie rien). Commande non transmise.",
    };
  }

  /**
   * Retire definitivement un boitier de la flotte.
   *
   * Un boitier encore lie est DETACHE dans la meme transaction plutot que
   * refuse : exiger un detachement prealable obligeait a deux gestes pour une
   * seule intention, et bloquait le nettoyage des enregistrements orphelins —
   * ceux qu'aucun appareil ne matche et dont personne ne se souvient pourquoi
   * ils sont lies.
   *
   * Ce qui DISPARAIT : le boitier, son dernier heartbeat, son historique
   * d'affectations (cascade en base).
   * Ce qui RESTE : la machine, ses evenements, ses ordres de reparation. Ils
   * appartiennent a la MACHINE — on retire un capteur, on n'efface pas ce
   * qu'il a mesure.
   */
  async remove(id: string) {
    const jetson = await this.rawPrisma.jetson.findUnique({
      where: { id },
      include: { machine: { select: { id: true, name: true } } },
    });
    if (!jetson) throw new NotFoundException('Boitier introuvable');

    const detachedFrom = jetson.machine?.name ?? null;

    await this.rawPrisma.$transaction([
      // Detacher AVANT de supprimer : `Jetson.machineId` n'est pas en cascade
      // (une machine ne doit jamais disparaitre avec son boitier), et laisser
      // le lien ouvert le temps de la suppression exposerait une machine
      // pointant sur une ligne en train d'etre effacee.
      ...(jetson.machineId
        ? [this.rawPrisma.jetson.update({ where: { id }, data: { machineId: null } })]
        : []),
      this.rawPrisma.jetson.delete({ where: { id } }),
    ]);
    await this.targets.invalidateAll();
    if (jetson.machineId) await this.broadcaster.broadcast(jetson.machineId);

    return {
      deleted: true,
      matricule: jetson.matricule,
      label: jetson.label,
      detachedFrom,
    };
  }

  /**
   * Ecarte un boitier DETECTE de la liste.
   *
   * Ce n'est pas une suppression : il n'est pas en base. On oublie ce qu'on a
   * vu — s'il continue d'emettre, il reapparaitra au battement suivant. C'est
   * volontaire : masquer durablement un appareil qui parle reviendrait a se
   * cacher un fait du reseau.
   */
  async dismissDetected(matricule: string) {
    if (!matricule?.trim()) throw new BadRequestException('Matricule requis');
    await this.detected.forget(matricule.trim());
    this.gateway.emitDetectedChanged();
    return { dismissed: true, matricule: matricule.trim() };
  }

  /** Boitiers de la societe, disponibles pour une affectation. */
  async findAvailable(user: AuthUser, companyId?: string) {
    const targetCompany = user.role === 'SUPER_ADMIN' ? (companyId ?? null) : user.companyId;
    if (!targetCompany) return [];
    const jetsons = await this.rawPrisma.jetson.findMany({
      where: { companyId: targetCompany, machineId: null },
      include: JETSON_VIEW,
      orderBy: { label: 'asc' },
    });
    // Seuil adapté à CHAQUE boîtier — la Flotte et le cron lisent le même.
    return jetsons.map((j) => withDerivedStatus(j, this.liveness.thresholdFor(j.id)));
  }

  /**
   * Charge le boitier en verifiant que l'appelant a le droit d'agir dessus.
   * Un CLIENT_ADMIN ne pilote que les boitiers alloues a SA societe.
   */
  private async findOwnedJetson(id: string, user: AuthUser) {
    const jetson = await this.rawPrisma.jetson.findUnique({ where: { id } });
    if (!jetson) throw new NotFoundException('Boitier introuvable');
    if (user.role !== 'SUPER_ADMIN' && jetson.companyId !== user.companyId) {
      throw new NotFoundException('Boitier introuvable');
    }
    return jetson;
  }
}
