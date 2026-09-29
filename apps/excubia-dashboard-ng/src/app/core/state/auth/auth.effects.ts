import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, exhaustMap, map, of, tap } from 'rxjs';
import { AuthApiService } from '@core/auth/auth-api.service';
import { TokenStore } from '@core/tokens/token-store';
import { NotificationService } from '@core/errors/notification.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { RealtimeService } from '@core/realtime/realtime.service';
import { authActions } from './auth.actions';

/**
 * `exhaustMap` sur la soumission du login : un double-clic ne doit pas lancer
 * deux authentifications concurrentes dont la seconde ecraserait la premiere.
 * Les soumissions suivantes sont ignorees tant que la premiere est en vol.
 *
 * Les jetons sont ecrits ICI, avant l'emission de `loginSucceeded` — et non
 * dans un effect qui reagirait a l'action. Les effects abonnes a
 * `loginSucceeded` (ouverture du socket, chargement des societes) s'executent
 * dans l'ordre alphabetique de leurs noms d'export : l'ancien `persistToken$`
 * passait APRES `connectRealtime$`, qui ne trouvait donc aucun jeton et
 * n'ouvrait jamais le socket avant un rechargement de page. Seule autre
 * ecriture : la rotation, dans `RefreshTokenStrategy`.
 */
export const login$ = createEffect(
  (actions$ = inject(Actions), api = inject(AuthApiService), tokens = inject(TokenStore)) =>
    actions$.pipe(
      ofType(authActions.loginSubmitted),
      exhaustMap(({ email, password }) =>
        api.login({ email, password }).pipe(
          tap(({ token, refreshToken }) => tokens.write(token, refreshToken)),
          map(({ user }) => authActions.loginSucceeded({ user })),
          catchError((error: unknown) => of(authActions.loginFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const redirectAfterLogin$ = createEffect(
  (actions$ = inject(Actions), router = inject(Router)) =>
    actions$.pipe(
      ofType(authActions.loginSucceeded),
      tap(() => void router.navigate(['/'])),
    ),
  { functional: true, dispatch: false },
);

export const notifyLoginFailure$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(authActions.loginFailed),
      tap(({ failure }) => notifications.error(failure.message, 'Connexion refusée')),
    ),
  { functional: true, dispatch: false },
);

/**
 * Restauration de session au demarrage.
 *
 * On ne fait pas confiance a la simple presence d'un jeton : il peut avoir
 * expire, ou l'utilisateur avoir ete desactive cote serveur. `/auth/me` est
 * l'unique verdict — c'est le meme principe que le rechargement en base
 * qu'opere le guard cote serveur a chaque requete.
 */
export const restoreSession$ = createEffect(
  (actions$ = inject(Actions), api = inject(AuthApiService), tokens = inject(TokenStore)) =>
    actions$.pipe(
      ofType(authActions.sessionRestoreRequested),
      exhaustMap(() => {
        if (!tokens.read()) return of(authActions.sessionRestoreFailed());
        return api.me().pipe(
          map((user) => authActions.sessionRestored({ user })),
          catchError(() => of(authActions.sessionRestoreFailed())),
        );
      }),
    ),
  { functional: true },
);

/**
 * Toutes les fins de session convergent ici — deconnexion volontaire, jeton
 * expire, restauration impossible. Un seul chemin de nettoyage, donc aucun
 * risque qu'une des trois oublie de purger le jeton ou de fermer le socket.
 */
export const endSession$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(authActions.logoutRequested, authActions.sessionExpired, authActions.sessionRestoreFailed),
      map(() => authActions.sessionEnded()),
    ),
  { functional: true },
);

export const cleanUpSession$ = createEffect(
  (
    actions$ = inject(Actions),
    tokens = inject(TokenStore),
    realtime = inject(RealtimeService),
    router = inject(Router),
  ) =>
    actions$.pipe(
      ofType(authActions.sessionEnded),
      tap(() => {
        tokens.clear();
        realtime.disconnect();
        void router.navigate(['/login']);
      }),
    ),
  { functional: true, dispatch: false },
);

/**
 * Le socket exige desormais un JWT dans son handshake et place la connexion
 * dans la room de sa societe. On l'ouvre donc quand — et seulement quand — une
 * session existe reellement.
 */
export const connectRealtime$ = createEffect(
  (actions$ = inject(Actions), realtime = inject(RealtimeService)) =>
    actions$.pipe(
      ofType(authActions.loginSucceeded, authActions.sessionRestored),
      tap(() => realtime.connect()),
    ),
  { functional: true, dispatch: false },
);
