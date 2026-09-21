import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { Store } from '@ngrx/store';
import { filter, map, take } from 'rxjs';
import { selectAuthInitializing, selectIsAuthenticated } from '@core/state/auth/auth.selectors';

/**
 * Exige une session.
 *
 * Le guard ATTEND la fin de la restauration de session avant de trancher : au
 * premier chargement, l'etat est "on ne sait pas encore", et rediriger a ce
 * moment-la ejecterait un utilisateur pourtant connecte a chaque rafraichissement
 * de page. `filter` sur `initializing` supprime cette course.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const store = inject(Store);
  const router = inject(Router);

  return store.select(selectAuthInitializing).pipe(
    filter((initializing) => !initializing),
    take(1),
    map(() => store.selectSignal(selectIsAuthenticated)()),
    map((isAuthenticated) =>
      isAuthenticated ? true : router.createUrlTree(['/login'], { queryParams: { redirectTo: state.url } }),
    ),
  );
};

/** Empeche un utilisateur deja connecte de revenir sur l'ecran de connexion. */
export const anonymousGuard: CanActivateFn = () => {
  const store = inject(Store);
  const router = inject(Router);

  return store.select(selectAuthInitializing).pipe(
    filter((initializing) => !initializing),
    take(1),
    map(() => store.selectSignal(selectIsAuthenticated)()),
    map((isAuthenticated) => (isAuthenticated ? router.createUrlTree(['/']) : true)),
  );
};
