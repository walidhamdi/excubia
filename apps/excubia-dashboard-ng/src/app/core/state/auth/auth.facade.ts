import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { authActions } from './auth.actions';
import {
  selectAuthFailure,
  selectAuthInitializing,
  selectAuthLoading,
  selectAuthUser,
  selectCurrentRole,
  selectIsAuthenticated,
  selectIsSuperAdmin,
  selectOwnCompany,
} from './auth.selectors';

/**
 * Seul point de contact des composants avec l'etat d'authentification.
 *
 * Les composants n'injectent jamais le Store : ils ne connaissent donc ni les
 * actions ni la forme du state. On peut restructurer le slice — ou le
 * remplacer — sans toucher une seule vue, et les tests de composants n'ont
 * qu'une facade a simuler.
 *
 * L'etat est expose en `Signal` : les templates le lisent sans souscription,
 * ce qui supprime toute fuite memoire et va de pair avec OnPush.
 */
@Injectable({ providedIn: 'root' })
export class AuthFacade {
  private readonly store = inject(Store);

  readonly user = this.store.selectSignal(selectAuthUser);
  readonly role = this.store.selectSignal(selectCurrentRole);
  readonly isAuthenticated = this.store.selectSignal(selectIsAuthenticated);
  readonly isSuperAdmin = this.store.selectSignal(selectIsSuperAdmin);
  readonly ownCompany = this.store.selectSignal(selectOwnCompany);
  readonly loading = this.store.selectSignal(selectAuthLoading);
  readonly initializing = this.store.selectSignal(selectAuthInitializing);
  readonly failure = this.store.selectSignal(selectAuthFailure);

  login(email: string, password: string): void {
    this.store.dispatch(authActions.loginSubmitted({ email, password }));
  }

  logout(): void {
    this.store.dispatch(authActions.logoutRequested());
  }

  restoreSession(): void {
    this.store.dispatch(authActions.sessionRestoreRequested());
  }
}
