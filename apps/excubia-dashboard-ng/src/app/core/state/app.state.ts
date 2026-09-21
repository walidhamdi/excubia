import type { ActionReducerMap, MetaReducer } from '@ngrx/store';
import { isDevMode } from '@angular/core';
import { authFeature, type AuthState } from './auth/auth.reducer';
import { tenantFeature, type TenantState } from './tenant/tenant.reducer';

/**
 * Etat racine : uniquement ce qui est transverse. Chaque feature metier
 * enregistre son propre slice au chargement paresseux de sa route, pour que
 * son reducer ne pese pas dans le bundle initial.
 */
export interface AppState {
  readonly [authFeature.name]: AuthState;
  readonly [tenantFeature.name]: TenantState;
}

export const rootReducers: ActionReducerMap<AppState> = {
  [authFeature.name]: authFeature.reducer,
  [tenantFeature.name]: tenantFeature.reducer,
};

export const metaReducers: MetaReducer<AppState>[] = isDevMode() ? [] : [];
