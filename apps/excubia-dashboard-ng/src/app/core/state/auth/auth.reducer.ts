import { createFeature, createReducer, on } from '@ngrx/store';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { authActions } from './auth.actions';

export interface AuthState {
  readonly user: AuthenticatedUser | null;
  readonly loading: boolean;
  /** Vrai tant qu'on ignore si un jeton existant est encore valable. */
  readonly initializing: boolean;
  readonly failure: ApiFailure | null;
}

const initialState: AuthState = {
  user: null,
  loading: false,
  initializing: true,
  failure: null,
};

/**
 * `createFeature` genere selecteurs et cle de feature depuis le reducer : plus
 * de chaine 'auth' recopiee a la main dans les selecteurs, donc plus de risque
 * de desynchronisation.
 *
 * Aucun etat derive n'est stocke (pas de `isAuthenticated` par exemple) : il
 * se calcule dans un selecteur memoise, ce qui rend impossible qu'il contredise
 * `user`.
 */
export const authFeature = createFeature({
  name: 'auth',
  reducer: createReducer(
    initialState,
    on(authActions.loginSubmitted, (state): AuthState => ({ ...state, loading: true, failure: null })),
    on(
      authActions.loginSucceeded,
      (state, { user }): AuthState => ({ ...state, user, loading: false, initializing: false, failure: null }),
    ),
    on(
      authActions.loginFailed,
      (state, { failure }): AuthState => ({ ...state, user: null, loading: false, failure }),
    ),

    on(authActions.sessionRestoreRequested, (state): AuthState => ({ ...state, initializing: true })),
    on(
      authActions.sessionRestored,
      (state, { user }): AuthState => ({ ...state, user, initializing: false, failure: null }),
    ),
    on(
      authActions.sessionRestoreFailed,
      (state): AuthState => ({ ...state, user: null, initializing: false }),
    ),

    on(
      authActions.sessionEnded,
      (): AuthState => ({ ...initialState, initializing: false }),
    ),
  ),
});
