import { createFeature, createReducer, on } from '@ngrx/store';
import type { CompanyRef } from '@core/models/company-ref.model';
import { authActions } from '@core/state/auth/auth.actions';
import { tenantActions } from './tenant.actions';

/**
 * Societe qu'un SUPER_ADMIN pilote actuellement, et liste de celles qu'il peut
 * piloter.
 *
 * A distinguer de la societe d'APPARTENANCE (slice auth) : un CLIENT_ADMIN a
 * la seconde et jamais la premiere. Garder les deux notions separees evite le
 * bug ou l'on filtrerait sur "sa" societe un compte qui n'en a pas.
 */
export interface TenantState {
  readonly activeCompanyId: string | null;
  readonly selectableCompanies: readonly CompanyRef[];
}

const initialState: TenantState = { activeCompanyId: null, selectableCompanies: [] };

export const tenantFeature = createFeature({
  name: 'tenant',
  reducer: createReducer(
    initialState,
    on(
      tenantActions.companySelected,
      (state, { companyId }): TenantState => ({ ...state, activeCompanyId: companyId }),
    ),
    on(tenantActions.selectionCleared, (state): TenantState => ({ ...state, activeCompanyId: null })),
    on(
      tenantActions.selectableCompaniesLoaded,
      (state, { companies }): TenantState => ({ ...state, selectableCompanies: companies }),
    ),
    // Une selection ne doit jamais survivre a un changement de compte : elle
    // partirait en `?companyId=` d'une autre societe, que le serveur refuse en
    // 403 sur tous les chargements.
    on(authActions.sessionEnded, (): TenantState => initialState),
    on(authActions.loginSucceeded, (): TenantState => initialState),
  ),
});
