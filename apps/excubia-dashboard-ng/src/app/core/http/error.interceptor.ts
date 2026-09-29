import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { catchError, retry, switchMap, throwError, timer } from 'rxjs';
import { TokenRefreshStrategy } from '@core/tokens/token-refresh.strategy';
import { authActions } from '@core/state/auth/auth.actions';

/**
 * Un 401 sur le login est un mauvais mot de passe, pas une session perdue ; un
 * 401 sur le refresh est traite par la strategie elle-meme (sinon : boucle).
 */
const isAuthEndpoint = (url: string): boolean =>
  url.includes('/auth/login') || url.includes('/auth/refresh');

/** Statuts d'une panne passagere (reseau, proxy, redemarrage du backend). */
const TRANSIENT_STATUSES: ReadonlySet<number> = new Set([0, 502, 503, 504]);
const MAX_RETRIES = 2;

const statusOf = (error: unknown): number | null =>
  typeof error === 'object' && error !== null && 'status' in error ? (error as { status: number }).status : null;

/**
 * Traite les 401 a un seul endroit.
 *
 * Sans cela, chaque feature devrait deviner qu'un 401 signifie "session
 * morte" et declencher sa propre deconnexion — avec autant de chances de
 * diverger. Ici : on tente la strategie de rafraichissement, et si elle ne
 * peut rien (pas de refresh token, ou refresh refuse), on emet une seule action
 * de fin de session.
 *
 * Les autres statuts sont laisses remonter tels quels : c'est aux effects de
 * decider quoi en faire, via `toApiFailure`.
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const refreshStrategy = inject(TokenRefreshStrategy);
  const store = inject(Store);

  // Relance limitee des LECTURES sur panne passagere (500 ms puis 1,5 s). Jamais
  // une ecriture : un POST peut avoir ete applique avant que la reponse se perde.
  const sent =
    request.method === 'GET'
      ? next(request).pipe(
          retry({
            count: MAX_RETRIES,
            delay: (error: unknown, attempt: number) =>
              TRANSIENT_STATUSES.has(statusOf(error) ?? -1) ? timer(500 * 3 ** (attempt - 1)) : throwError(() => error),
          }),
        )
      : next(request);

  return sent.pipe(
    catchError((error: unknown) => {
      const isExpiredSession =
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        (error as { status: number }).status === 401 &&
        !isAuthEndpoint(request.url);

      if (!isExpiredSession) return throwError(() => error);

      return refreshStrategy.refresh().pipe(
        switchMap((token) => {
          if (!token) {
            store.dispatch(authActions.sessionExpired());
            return throwError(() => error);
          }
          return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
        }),
      );
    }),
  );
};
