import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Cron } from '@nestjs/schedule';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrincipalService } from '../auth/principal.service';
import { DEVICE_NOTIFICATIONS_ENABLED, NOTIFICATIONS_ENABLED } from '../common/feature-flags';
import { verifyOptions } from '../auth/jwt-options';
import type { AppConfig } from '../config/configuration';
import type { AuthUser, JwtPayload } from '../auth/auth-user';
import type { MachineStateCategory, MachineStatus, StopReasonSource } from '@prisma/client';

/** Room recevant l'activite de TOUTES les societes — reservee aux SUPER_ADMIN. */
const PLATFORM_ROOM = 'platform';

const companyRoom = (companyId: string) => `company:${companyId}`;

/** Charge utile de `jetson:presence`. Voir `emitJetsonPresence`. */
export interface JetsonPresencePayload {
  id: string;
  matricule: string;
  online: boolean;
  /** ISO du dernier signe de vie connu. */
  lastSignalAt: string | null;
}

/** Charge utile de `machine:state`. Voir `emitMachineState`. */
export interface MachineStatePayload {
  machineId: string;
  category: MachineStateCategory;
  /** Ce que portait `Machine.status` à l'ouverture, pour expliquer un désaccord. */
  rawStatus: MachineStatus;
  /** ISO. Antidaté à l'instant réel du changement, pas à sa confirmation. */
  startedAt: string;
  /** `null` = première période connue pour cette machine. */
  previousCategory: MachineStateCategory | null;
  reasonSource: StopReasonSource | null;
  reasonCode: string | null;
}

/**
 * Marge accordee au client pour rafraichir son jeton avant que le serveur ne
 * coupe. Une reconnexion est instantanee ; une coupure a la seconde pres
 * couperait pendant que la requete de rafraichissement est en vol.
 */
const REAUTH_GRACE_MS = 30_000;

/**
 * Les libelles de zone ne sont uniques QUE dans une societe : deux usines ont
 * chacune leur « Zone A ». Une room `zone:Zone A` melangerait donc leurs
 * techniciens — d'ou le prefixe par societe.
 */
const zoneRoom = (companyId: string, zone: string) => `company:${companyId}:zone:${zone}`;

/**
 * Faut-il sonner pour cet ordre ? Seulement s'il est CRITICAL, et seulement
 * la PREMIERE fois qu'on le voit (front montant) : `seen` retient les ordres
 * deja annonces. Borne a `cap` entrees, les plus anciennes sortent d'abord.
 */
export function shouldNotifyOrder(
  seen: Set<string>,
  order: { id?: string; priority?: string | null } | null | undefined,
  cap = 1000,
): boolean {
  if (!order?.id || order.priority !== 'CRITICAL' || seen.has(order.id)) return false;
  seen.add(order.id);
  // ponytail: memoire par processus, perdue au redemarrage — un ordre recree
  // apres restart re-sonnerait. Persister (colonne notifiedAt) si ca gene.
  if (seen.size > cap) seen.delete(seen.values().next().value as string);
  return true;
}

type SocketUser = Pick<AuthUser, 'id' | 'role' | 'companyId'> & {
  /** Expiration (ms epoch) de l'access token qui a ouvert — ou prolonge — la connexion. */
  tokenExpiresAt: number;
};

/**
 * Passerelle temps reel.
 *
 * Jusqu'ici la connexion etait anonyme et chaque emission partait en
 * `server.emit()`, c'est-a-dire en broadcast vers tous les navigateurs
 * connectes, toutes societes confondues. Cote React ca ne se voyait pas — la
 * page n'affichait que ce qu'elle avait elle-meme charge — mais la donnee
 * traversait bien la frontiere du tenant, et tout client qui la stocke (un
 * Store NgRx, par exemple) l'exposerait.
 *
 * Desormais :
 *   - la connexion exige un JWT valide dans le handshake, verifie contre la
 *     base comme le fait JwtAuthGuard pour l'HTTP ;
 *   - chaque socket rejoint la room de SA societe (ou `platform` pour un
 *     SUPER_ADMIN, cross-societes par definition) ;
 *   - chaque emission cible une societe explicitement — l'appelant doit fournir
 *     le companyId, il ne peut donc pas l'omettre silencieusement.
 *
 * CE QUI CHANGE AU LOT « durcissement auth ». Le handshake n'etait verifie
 * QU'UNE FOIS. Une connexion ouverte avec un jeton de 24 h restait alimentee
 * 24 h, meme si le compte etait desactive, retrograde ou change de societe la
 * minute suivante : l'HTTP rechargeait a chaque requete, le socket ne
 * revoyait jamais rien. Avec des access tokens de 15 minutes, un socket aurait
 * survecu a 96 expirations.
 *
 * Deux mecanismes, complementaires :
 *   (A) le client renvoie son nouveau jeton apres chaque rafraichissement
 *       (`auth:refresh`), qui est reverifie et repousse l'echeance ;
 *   (B) un balayage serveur coupe ce qui n'a pas ete rafraichi.
 *
 * A seul dependrait de la bonne volonte du client ; B seul laisserait passer
 * une minute de sursis. Ensemble, un socket ne survit jamais a son jeton.
 */
/**
 * Meme regle CORS que l'HTTP (voir `main.ts`) : liste blanche, PLUS toute
 * origine locale hors production. Le socket ne doit etre ni plus ouvert ni plus
 * ferme que l'API — plus ouvert serait la porte laissee entrebaillee a cote de
 * celle qu'on vient de fermer, plus ferme couperait le temps reel a un client
 * dont les requetes HTTP passent.
 *
 * `!origin` est accepte : socket.io depuis une application mobile NATIVE
 * n'envoie pas d'en-tete `Origin`.
 */
const LOCAL_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

const allowedOrigins = () =>
  (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins().includes(origin)) return callback(null, true);
      if (process.env.NODE_ENV !== 'production' && LOCAL_ORIGIN.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  },
})
export class EventsGateway implements OnGatewayConnection {
  private readonly logger = new Logger(EventsGateway.name);
  private readonly verify: ReturnType<typeof verifyOptions>;

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    // Meme chargement que JwtAuthGuard, cache invalide a l'ecriture compris.
    private readonly principals: PrincipalService,
    config: ConfigService<AppConfig, true>,
  ) {
    // Memes options que l'HTTP : algorithme unique, emetteur et audience
    // exiges. Un jeton refuse par l'API ne doit pas etre accepte par le socket.
    this.verify = verifyOptions(config.get('jwt', { infer: true }));
  }

  private static extractToken(client: Socket): string | undefined {
    const fromAuth = (client.handshake.auth as { token?: string } | undefined)?.token;
    if (fromAuth) return fromAuth.replace(/^Bearer /, '');
    const header = client.handshake.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice('Bearer '.length);
    }
    return undefined;
  }

  /**
   * Verifie un jeton et recharge le compte. Partage par le handshake et par la
   * reauthentification : deux chemins d'entree, une seule regle.
   */
  private async authenticate(token: string | undefined): Promise<SocketUser> {
    if (!token) throw new Error('token manquant');

    const payload = this.jwt.verify<JwtPayload & { exp?: number }>(token, this.verify);
    // Le compte est RELU en base, jamais deduit du jeton — meme regle que
    // JwtAuthGuard. Un compte desactive ne doit pas pouvoir prolonger sa
    // connexion avec un jeton encore valide.
    const user = await this.principals.load(payload.id);
    if (!user || !user.isActive) throw new Error('utilisateur inconnu ou desactive');
    if (user.role !== 'SUPER_ADMIN' && !user.companyId) {
      throw new Error('compte sans societe rattachee');
    }
    if (user.companyId && !(await this.principals.isCompanyActive(user.companyId))) {
      throw new Error('societe desactivee');
    }

    return {
      id: user.id,
      role: user.role,
      companyId: user.companyId,
      // `exp` est en secondes. Absent (jeton sans expiration, impossible ici),
      // on retombe sur « maintenant », donc sur une coupure immediate : mieux
      // vaut couper a tort que d'accorder une session eternelle.
      tokenExpiresAt: payload.exp ? payload.exp * 1000 : Date.now(),
    };
  }

  async handleConnection(client: Socket) {
    try {
      const socketUser = await this.authenticate(EventsGateway.extractToken(client));
      client.data.user = socketUser;

      if (socketUser.role === 'SUPER_ADMIN') {
        await client.join(PLATFORM_ROOM);
      } else {
        await client.join(companyRoom(socketUser.companyId!));
      }
    } catch (err) {
      // Deconnexion plutot que socket muet : le client sait ainsi qu'il doit se
      // reauthentifier, au lieu d'attendre indefiniment des evenements.
      this.logger.warn(`Connexion socket refusee: ${(err as Error).message}`);
      client.emit('auth:error', { message: 'Authentification requise' });
      client.disconnect(true);
    }
  }

  /**
   * (A) Le client presente son nouvel access token apres un rafraichissement.
   *
   * L'identite est REVERIFIEE, pas seulement l'echeance : entre deux jetons,
   * un compte a pu etre desactive ou change de societe. Un changement de
   * societe fait donc changer de room.
   */
  @SubscribeMessage('auth:refresh')
  async handleAuthRefresh(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: string | { token?: string },
  ) {
    const token = typeof body === 'string' ? body : body?.token;
    const previous = client.data.user as SocketUser | undefined;
    try {
      const next = await this.authenticate(token);
      // Un jeton d'un AUTRE compte ne prolonge pas cette connexion : ce serait
      // un moyen de reutiliser un socket deja place dans une room.
      if (previous && previous.id !== next.id) throw new Error('jeton d\'un autre compte');

      client.data.user = next;

      // La societe a change : on quitte l'ancienne room avant de rejoindre la
      // nouvelle, sinon le socket recevrait les deux.
      const targetRoom = next.role === 'SUPER_ADMIN' ? PLATFORM_ROOM : companyRoom(next.companyId!);
      for (const room of client.rooms) {
        if ((room === PLATFORM_ROOM || room.startsWith('company:')) && room !== targetRoom) {
          client.leave(room);
        }
      }
      await client.join(targetRoom);
      return { ok: true, expiresAt: next.tokenExpiresAt };
    } catch (err) {
      this.logger.warn(`Reauthentification socket refusee: ${(err as Error).message}`);
      client.emit('auth:error', { message: 'Authentification requise' });
      client.disconnect(true);
      return { ok: false };
    }
  }

  /**
   * (B) Balayage : coupe les connexions dont le jeton a expire.
   *
   * Toutes les 30 secondes, avec 30 secondes de marge — un client qui
   * rafraichit normalement n'est jamais coupe, un client qui ne le fait pas ne
   * survit pas plus d'une minute a son jeton.
   *
   * Le compte n'est PAS relu ici : ce balayage traverse toutes les connexions
   * ouvertes, et le faire couterait une requete par socket toutes les 30 s. La
   * revocation d'un compte prend donc effet a la prochaine expiration du
   * jeton, soit 15 minutes au pire — la meme borne que l'HTTP, ou un access
   * token deja emis reste valable jusqu'a son terme.
   */
  @Cron('*/30 * * * * *')
  sweepExpiredSockets(): void {
    if (!this.server) return;
    const deadline = Date.now() - REAUTH_GRACE_MS;
    let closed = 0;
    for (const [, client] of this.server.sockets.sockets) {
      const user = client.data.user as SocketUser | undefined;
      if (!user) continue;
      if (user.tokenExpiresAt < deadline) {
        client.emit('auth:error', { message: 'Session expiree' });
        client.disconnect(true);
        closed++;
      }
    }
    if (closed > 0) this.logger.log(`${closed} socket(s) ferme(s) — jeton expire`);
  }

  /**
   * Emission ciblee : la societe concernee + les super-admins connectes. Toutes
   * les methodes publiques passent par ici — c'est le seul endroit qui decide
   * qui recoit quoi.
   */
  private broadcast(companyId: string, event: string, payload: unknown) {
    this.server.to([companyRoom(companyId), PLATFORM_ROOM]).emit(event, payload);
  }

  private broadcastToZone(companyId: string, zone: string, event: string, payload: unknown) {
    this.server.to([zoneRoom(companyId, zone), PLATFORM_ROOM]).emit(event, payload);
  }

  /**
   * Selecteur de societe d'un SUPER_ADMIN, applique au FLUX et non a
   * l'affichage.
   *
   * Jusqu'ici un SUPER_ADMIN recevait tout, toujours : la room `platform`
   * portait le trafic de toutes les societes quel que soit le selecteur, et
   * c'est le dashboard qui tamisait. La donnee traversait donc le reseau avant
   * d'etre filtree dans le navigateur — un filtrage cote client n'est pas un
   * filtrage.
   *
   * `companyId: null` (« Toutes ») revient a la room plateforme : c'est un
   * choix explicite du seul role qui a le droit de tout voir, pas un defaut
   * subi.
   *
   * Sans effet pour les autres roles : leur room est fixee par leur compte, et
   * c'est ce qui garantit qu'aucun message ne peut la deplacer.
   */
  @SubscribeMessage('select:company')
  async handleSelectCompany(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: string | null | { companyId?: string | null },
  ) {
    const user = client.data.user as SocketUser | undefined;
    if (user?.role !== 'SUPER_ADMIN') return { ok: false, reason: 'non applicable' };

    const companyId =
      typeof body === 'string' ? body : body && typeof body === 'object' ? body.companyId : null;

    for (const room of client.rooms) {
      if (room === PLATFORM_ROOM || room.startsWith('company:')) client.leave(room);
    }
    const target = companyId ? companyRoom(companyId) : PLATFORM_ROOM;
    await client.join(target);
    return { ok: true, room: target };
  }

  // Le tech mobile envoie 'join:zone' a la connexion. La zone est resolue DANS
  // sa societe : il ne peut pas rejoindre celle d'une autre usine, meme en
  // devinant le libelle.
  @SubscribeMessage('join:zone')
  handleJoinZone(@ConnectedSocket() client: Socket, @MessageBody() zone: string) {
    const user = client.data.user as SocketUser | undefined;
    if (!zone || !user?.companyId) return;

    const prefix = `company:${user.companyId}:zone:`;
    for (const room of client.rooms) {
      if (room.startsWith(prefix)) client.leave(room);
    }
    const roomName = zoneRoom(user.companyId, zone);
    client.join(roomName);
    return { joined: roomName };
  }

  emitMachineUpdate(companyId: string, machine: unknown) {
    this.broadcast(companyId, 'machine:update', machine);
  }

  /**
   * Le RÉGIME de la machine a changé — la seule source qui dise la vérité.
   *
   * Distinct de `machine:update`, qui porte `Machine.status` : cette colonne
   * est écrasée toutes les 2 s par deux capteurs qui se courent après, et ne
   * connaît ni `TELEMETRY_LOSS` ni `SLEEP` (ce ne sont pas des `MachineStatus`).
   * La catégorie, elle, sort du registre à précédence et hystérésis — c'est
   * elle que l'écran doit montrer.
   *
   * Charge utile VOLONTAIREMENT légère : `machine:update` relit la machine avec
   * trois relations à chaque trame ; ici on n'envoie que ce qui a changé, parce
   * qu'un changement de catégorie est rare et doit rester bon marché.
   */
  emitMachineState(companyId: string, state: MachineStatePayload) {
    this.broadcast(companyId, 'machine:state', state);
  }

  emitNewEvent(companyId: string, event: unknown) {
    this.broadcast(companyId, 'event:new', event);
  }

  /**
   * Une question vient d'etre posee au terrain.
   *
   * Diffusee dans la room SOCIETE — le cloisonnement tenant reste celui du lot
   * de durcissement. Le ciblage par technicien voyage dans `targetUserIds` et
   * s'applique cote client : ce n'est PAS une protection, c'est un confort
   * d'affichage. La protection est a la LECTURE de la file, doublement bornee
   * (societe + assignation), et c'est elle qui fait foi.
   */
  emitValidationRequest(companyId: string, payload: { targetUserIds: string[] } & Record<string, unknown>) {
    this.broadcast(companyId, 'validation:new', payload);
  }

  /** Une reponse est arrivee : le web se met a jour sans rechargement. */
  emitValidationAnswered(companyId: string, payload: unknown) {
    this.broadcast(companyId, 'validation:answered', payload);
  }

  emitNewTicket(companyId: string, ticket: unknown) {
    // Double emission maintenue tant que le dashboard React et le mobile
    // ecoutent `ticket:*`. A retirer quand le front Angular aura la parite et
    // que le mobile aura bascule sur `repair-order:*`.
    this.broadcast(companyId, 'ticket:new', ticket);
    this.broadcast(companyId, 'repair-order:new', ticket);
    const order = ticket as { id?: string; priority?: string; errorCode?: string | null; machine?: { name?: string } };
    if (shouldNotifyOrder(this.notifiedOrders, order)) {
      this.emitEscalation(companyId, {
        repairOrderId: order.id,
        priority: order.priority,
        machineName: order.machine?.name ?? null,
        errorCode: order.errorCode ?? null,
      });
    }
  }

  /** Ordres CRITICAL deja annonces — voir `shouldNotifyOrder`. */
  private readonly notifiedOrders = new Set<string>();

  emitTicketUpdate(companyId: string, ticket: unknown) {
    this.broadcast(companyId, 'ticket:update', ticket);
    this.broadcast(companyId, 'repair-order:update', ticket);
  }

  // Alias canoniques pour les appelants employant le nouveau vocabulaire.
  emitNewRepairOrder(companyId: string, repairOrder: unknown) {
    this.emitNewTicket(companyId, repairOrder);
  }

  emitRepairOrderUpdate(companyId: string, repairOrder: unknown) {
    this.emitTicketUpdate(companyId, repairOrder);
  }

  /**
   * Etat d'escalade d'un ordre qui change (alerte, rappel, refus, « je m'en
   * occupe », pause). PAS soumis a `NOTIFICATIONS_ENABLED` : ce n'est pas un
   * bandeau, c'est le rafraichissement des ecrans qui suivent l'ordre.
   */
  emitEscalationUpdate(companyId: string, data: { repairOrderId: string } & Record<string, unknown>) {
    this.broadcast(companyId, 'escalation:update', data);
  }

  emitEscalation(companyId: string, data: unknown) {
    // Purement notificatif — l'ordre qu'il accompagne est deja pousse par
    // `ticket:new`. Appele par `emitNewTicket`, ordres CRITICAL seulement.
    if (!NOTIFICATIONS_ENABLED) return;
    this.broadcast(companyId, 'escalation:triggered', data);
  }

  // Wake — diffusion societe (admin) + ciblage zone (techniciens mobile).
  emitWakePending(companyId: string, data: { zone?: string } & Record<string, unknown>) {
    this.broadcast(companyId, 'wake:pending', data);
    if (data.zone) this.broadcastToZone(companyId, data.zone, 'wake:pending:zone', data);
  }

  emitWakeDone(companyId: string, data: { zone?: string } & Record<string, unknown>) {
    this.broadcast(companyId, 'wake:done', data);
    if (data.zone) this.broadcastToZone(companyId, data.zone, 'wake:done:zone', data);
  }

  /**
   * Un boitier configure vient de passer en ligne ou hors ligne.
   *
   * Etat, pas notification : non soumis a NOTIFICATIONS_ENABLED. Emis sur les
   * FRONTS seulement (voir LivenessRegistry), il ne peut pas inonder. Un
   * boitier du pool plateforme n'a pas de societe : room plateforme seule.
   */
  emitJetsonPresence(companyId: string | null, payload: JetsonPresencePayload) {
    const rooms: string[] = [PLATFORM_ROOM];
    if (companyId) rooms.push(companyRoom(companyId));
    this.server.to(rooms).emit('jetson:presence', payload);
  }

  /**
   * Un Jetson vient d'etre detecte sur le reseau, pas encore rattache. Tant
   * qu'il n'est pas reclame il n'appartient a aucune societe : on notifie donc
   * la room `platform` (SUPER_ADMIN). S'il correspond deja a une Machine, on
   * previent aussi les admins de la societe concernee.
   */
  emitDeviceDetected(payload: unknown, companyId?: string | null) {
    // NOTIF-DISABLED: signal purement notificatif — le panneau « Détectés » de
    // la Flotte lit le registre en HTTP, il n'a pas besoin de ce push.
    if (!DEVICE_NOTIFICATIONS_ENABLED) return;
    const rooms: string[] = [PLATFORM_ROOM];
    if (companyId) rooms.push(companyRoom(companyId));
    this.server.to(rooms).emit('device:detected', payload);
  }

  /**
   * La liste des detectes a change (apparition, adoption, oubli). Signal NU,
   * diffuse a tous : chaque front relit SA vue — le SUPER_ADMIN toute la
   * liste, un CLIENT_ADMIN les seuls detectes de son reseau. Aucune donnee
   * d'appareil ne circule ici, donc rien ne fuit d'une usine a l'autre.
   *
   * Etat, pas notification : emis une fois par evenement de liste, jamais a
   * chaque battement — non soumis a NOTIFICATIONS_ENABLED.
   */
  emitDetectedChanged() {
    this.server.emit('jetson:detected', {});
  }

  /** Un Jetson detecte ne repond plus : le dashboard passe son statut hors ligne. */
  emitDeviceOffline(payload: unknown, companyId?: string | null) {
    // NOTIF-DISABLED: LA source du spam. Re-emis toutes les 30 s pour chaque
    // boitier muet, sans memoire de l'avoir deja dit. La presence hors ligne
    // reste lisible dans la Flotte, calculee a la lecture.
    if (!DEVICE_NOTIFICATIONS_ENABLED) return;
    const rooms: string[] = [PLATFORM_ROOM];
    if (companyId) rooms.push(companyRoom(companyId));
    this.server.to(rooms).emit('device:offline', payload);
  }
}
