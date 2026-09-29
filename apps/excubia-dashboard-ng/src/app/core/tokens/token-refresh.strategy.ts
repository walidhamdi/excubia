import { Injectable, inject } from '@angular/core';
import { Observable, Subject, catchError, finalize, map, of, shareReplay } from 'rxjs';
import { AuthApiService } from '@core/auth/auth-api.service';
import { TokenStore } from './token-store';

/**
 * Que faire quand le serveur repond 401.
 *
 * La decision est isolee derriere cette abstraction, et non cablee dans
 * l'intercepteur : l'intercepteur demande un jeton neuf, la strategie decide
 * comment l'obtenir (ouvert a l'extension, ferme a la modification).
 */
@Injectable({ providedIn: 'root', useFactory: () => inject(RefreshTokenStrategy) })
export abstract class TokenRefreshStrategy {
  protected readonly rotations = new Subject<string>();

  /**
   * Chaque nouvel access token obtenu. Le socket s'y abonne pour se
   * reauthentifier (`auth:refresh`) : sans cela le serveur le deconnecte a
   * l'expiration du jeton du handshake, 15 minutes apres la connexion.
   */
  readonly rotated$: Observable<string> = this.rotations.asObservable();

  /**
   * Emet le nouveau jeton, ou `null` si la session est irrecuperable — auquel
   * cas l'appelant doit deconnecter.
   */
  abstract refresh(): Observable<string | null>;
}

/**
 * Strategie courante : rotation via `POST /auth/refresh`.
 *
 * L'access token vit 15 minutes, le refresh token 7 jours et CHANGE a chaque
 * usage (meme contrat que `session.ts` du dashboard React).
 *
 * Rafraichissement **a vol unique** : plusieurs requetes qui prennent un 401 en
 * meme temps partagent la meme tentative. Sans cela, la deuxieme presenterait
 * un refresh token deja consomme — le serveur y voit une reutilisation et
 * revoque toute la famille, ce qui deconnecterait l'utilisateur.
 */
@Injectable({ providedIn: 'root' })
export class RefreshTokenStrategy extends TokenRefreshStrategy {
  private readonly api = inject(AuthApiService);
  private readonly tokens = inject(TokenStore);
  private inFlight: Observable<string | null> | null = null;

  refresh(): Observable<string | null> {
    if (this.inFlight) return this.inFlight;

    const refreshToken = this.tokens.readRefresh();
    if (!refreshToken) return of(null);

    this.inFlight = this.api.refresh(refreshToken).pipe(
      map(({ accessToken, refreshToken: rotated }) => {
        this.tokens.write(accessToken, rotated);
        this.rotations.next(accessToken);
        return accessToken;
      }),
      // Refresh refuse (expire, revoque, reutilise) : session irrecuperable.
      catchError(() => of(null)),
      // Libere dans tous les cas : la tentative suivante doit pouvoir repartir.
      finalize(() => {
        this.inFlight = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.inFlight;
  }
}
