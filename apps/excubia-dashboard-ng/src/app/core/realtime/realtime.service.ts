import { Injectable, inject, DestroyRef, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Observable, Subject } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { environment } from '@env/environment';
import { TokenStore } from '@core/tokens/token-store';
import { TokenRefreshStrategy } from '@core/tokens/token-refresh.strategy';
import { authActions } from '@core/state/auth/auth.actions';
import { selectIsSuperAdmin } from '@core/state/auth/auth.selectors';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

/**
 * Evenements temps reel emis par le serveur (mqtt-gateway/events.gateway.ts).
 * Chaque cle est un canal socket.io ; le typage evite les chaines magiques
 * dans les effects.
 */
export interface RealtimeEvents {
  readonly 'machine:update': unknown;
  readonly 'machine:state': unknown;
  readonly 'event:new': unknown;
  readonly 'repair-order:new': unknown;
  readonly 'repair-order:update': unknown;
  /** L'echelle d'escalade d'un ordre a bouge : `{ repairOrderId, ... }`. */
  readonly 'escalation:update': unknown;
  readonly 'validation:new': unknown;
  readonly 'validation:answered': unknown;
  readonly 'wake:pending': unknown;
  readonly 'wake:done': unknown;
  /** Un boitier passe en ligne / hors ligne (fronts seulement). */
  readonly 'jetson:presence': unknown;
  /** La liste des detectes a change — signal nu, chacun relit sa vue. */
  readonly 'jetson:detected': unknown;
  /** Emis seulement si le serveur tourne avec NOTIFICATIONS_ENABLED=true. */
  readonly 'device:detected': unknown;
  readonly 'device:offline': unknown;
}

export type RealtimeEventName = keyof RealtimeEvents;

export type RealtimeStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

/**
 * Unique point de contact avec socket.io.
 *
 * Le service n'interprete rien : il expose des flux typés que les effects de
 * chaque feature transforment en actions. Les composants ne s'y abonnent
 * jamais — sinon la donnee temps reel vivrait a deux endroits (le Store et le
 * composant) et divergerait.
 *
 * Contrat d'authentification du serveur, que ce service respecte :
 *  - le JWT est presente dans le handshake ;
 *  - apres CHAQUE rotation, le nouveau jeton doit etre presente par
 *    `auth:refresh`, sinon un balayage coupe le socket ~30 s apres
 *    l'expiration du jeton du handshake (`auth:error` puis deconnexion) ;
 *  - une deconnexion decidee par le serveur n'est JAMAIS retentee par
 *    socket.io-client : c'est a nous de rafraichir puis de reconnecter ;
 *  - un SUPER_ADMIN est replace dans la room plateforme a chaque connexion :
 *    son choix de societe (`select:company`) est donc a reemettre.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly tokens = inject(TokenStore);
  private readonly refreshStrategy = inject(TokenRefreshStrategy);
  private readonly store = inject(Store);
  private readonly isSuperAdmin = this.store.selectSignal(selectIsSuperAdmin);
  private readonly activeCompanyId = this.store.selectSignal(selectActiveCompanyId);

  private socket: Socket | null = null;
  private readonly streams = new Map<RealtimeEventName, Subject<unknown>>();
  /** Une seule tentative de reprise entre deux connexions reussies : jamais de boucle. */
  private recoveryAttempted = false;

  private readonly statusSignal = signal<RealtimeStatus>('disconnected');
  /** Etat de la connexion, pour un indicateur dans l'en-tete. */
  readonly status = this.statusSignal.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());

    this.refreshStrategy.rotated$
      .pipe(takeUntilDestroyed())
      .subscribe((token) => this.socket?.connected && this.socket.emit('auth:refresh', { token }));
  }

  connect(): void {
    this.disconnect();
    if (!this.tokens.read()) return;

    const socket = io(environment.socketUrl || window.location.origin, {
      // Reevalue a chaque tentative : une reconnexion presente le jeton courant.
      auth: (cb: (data: Record<string, unknown>) => void) => cb({ token: this.tokens.read() ?? '' }),
      transports: ['websocket', 'polling'],
    });
    this.socket = socket;
    this.statusSignal.set('connecting');

    socket.on('connect', () => {
      this.statusSignal.set('connected');
      this.recoveryAttempted = false;
      this.emitCompanySelection();
    });
    socket.io.on('reconnect_attempt', () => this.statusSignal.set('reconnecting'));
    socket.on('disconnect', (reason) => {
      if (reason === 'io client disconnect') return;
      if (reason === 'io server disconnect') {
        this.recoverFromServerDisconnect(socket);
        return;
      }
      // Coupure reseau : socket.io-client reconnecte seul, avec backoff.
      this.statusSignal.set('reconnecting');
    });

    for (const [name, subject] of this.streams) {
      socket.on(name, (payload: unknown) => subject.next(payload));
    }
  }

  disconnect(): void {
    // Instance propre a ce service : retirer tous ses ecouteurs ne touche
    // aucun autre consommateur.
    this.socket?.removeAllListeners();
    this.socket?.io.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.statusSignal.set('disconnected');
  }

  /** Reapplique le choix de societe d'un SUPER_ADMIN au flux (sans effet pour les autres roles). */
  emitCompanySelection(): void {
    if (!this.socket?.connected || !this.isSuperAdmin()) return;
    this.socket.emit('select:company', { companyId: this.activeCompanyId() });
  }

  /**
   * Flux d'un evenement. Le Subject est cree a la demande et conserve, pour
   * que l'abonnement survive aux reconnexions : un effect s'abonne une fois,
   * au demarrage de l'application.
   */
  on<T>(name: RealtimeEventName): Observable<T> {
    let subject = this.streams.get(name);
    if (!subject) {
      subject = new Subject<unknown>();
      this.streams.set(name, subject);
      this.socket?.on(name, (payload: unknown) => subject?.next(payload));
    }
    return subject.asObservable() as Observable<T>;
  }

  /**
   * Le serveur a coupe la connexion (jeton expire ou refuse). Un jeton neuf,
   * puis on rouvre ; si le rafraichissement est impossible, la session est
   * finie. Une seule tentative : un second refus juste apres ne relance rien.
   */
  private recoverFromServerDisconnect(socket: Socket): void {
    this.statusSignal.set('disconnected');
    if (this.recoveryAttempted) return;
    this.recoveryAttempted = true;

    this.refreshStrategy.refresh().subscribe((token) => {
      if (this.socket !== socket) return; // deconnecte ou remplace entre-temps
      if (!token) {
        this.store.dispatch(authActions.sessionExpired());
        return;
      }
      this.statusSignal.set('connecting');
      socket.connect();
    });
  }
}
