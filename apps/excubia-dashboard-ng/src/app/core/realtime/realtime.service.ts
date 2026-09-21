import { Injectable, inject, DestroyRef } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { environment } from '@env/environment';
import { TokenStore } from '@core/tokens/token-store';

/**
 * Evenements temps reel emis par le serveur, une fois la passerelle scopee par
 * societe. Chaque cle est un canal socket.io ; le typage evite les chaines
 * magiques dans les effects.
 */
export interface RealtimeEvents {
  readonly 'machine:update': unknown;
  readonly 'event:new': unknown;
  readonly 'repair-order:new': unknown;
  readonly 'repair-order:update': unknown;
  readonly 'escalation:triggered': unknown;
  readonly 'wake:pending': unknown;
  readonly 'wake:done': unknown;
}

export type RealtimeEventName = keyof RealtimeEvents;

/**
 * Unique point de contact avec socket.io.
 *
 * Le service n'interprete rien : il expose des flux typés que les effects de
 * chaque feature transforment en actions. Les composants ne s'y abonnent
 * jamais — sinon la donnee temps reel vivrait a deux endroits (le Store et le
 * composant) et divergerait.
 *
 * Le serveur exige un JWT dans le handshake et n'emet que vers la room de la
 * societe : sans jeton la connexion est refusee, et aucun evenement d'une
 * autre societe ne peut arriver ici.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly tokens = inject(TokenStore);
  private socket: Socket | null = null;
  private readonly streams = new Map<RealtimeEventName, Subject<unknown>>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  connect(): void {
    this.disconnect();
    const token = this.tokens.read();
    if (!token) return;

    this.socket = io(environment.socketUrl || window.location.origin, {
      // Reevalue a chaque tentative : une reconnexion apres changement de
      // compte presente naturellement le bon jeton.
      auth: (cb: (data: Record<string, unknown>) => void) => cb({ token: this.tokens.read() ?? '' }),
      transports: ['websocket', 'polling'],
    });

    for (const [name, subject] of this.streams) {
      this.socket.on(name, (payload: unknown) => subject.next(payload));
    }
  }

  disconnect(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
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
}
