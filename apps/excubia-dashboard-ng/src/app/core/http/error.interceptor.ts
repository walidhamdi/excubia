import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { catchError, switchMap, throwError } from 'rxjs';
import { TokenRefreshStrategy } from '@core/tokens/token-refresh.strategy';
import { authActions } from '@core/state/auth/auth.actions';

/**
 * Un 401 sur le login est un mauvais mot de passe, pas une session perdue ; un
 * 401 sur le refresh est traite par la strategie elle-meme (sinon : boucle).
 */
const isAuthEndpoint = (url: string): boolean =>
  url.includes('/auth/login') || url.includes('/auth/refresh');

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

  return next(request).pipe(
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
