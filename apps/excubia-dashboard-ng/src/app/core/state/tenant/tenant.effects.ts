import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { catchError, filter, map, of, switchMap, tap } from 'rxjs';
import { CompanyApiService } from '@domain/companies/company-api.service';
import { toCompanyRef } from '@domain/companies/company.mapper';
import { authActions } from '@core/state/auth/auth.actions';
import { selectIsSuperAdmin } from '@core/state/auth/auth.selectors';
import { RealtimeService } from '@core/realtime/realtime.service';
import { tenantActions } from './tenant.actions';

/**
 * Seul un SUPER_ADMIN dispose d'une liste de societes a piloter ; pour tout
 * autre role l'endpoint repond 403. On ne declenche donc la requete que
 * lorsqu'elle a un sens, plutot que de l'emettre et d'ignorer l'echec.
 */
export const loadSelectableCompaniesOnSession$ = createEffect(
  (actions$ = inject(Actions), store = inject(Store)) =>
    actions$.pipe(
      ofType(authActions.loginSucceeded, authActions.sessionRestored),
      filter(() => store.selectSignal(selectIsSuperAdmin)()),
      map(() => tenantActions.selectableCompaniesRequested()),
    ),
  { functional: true },
);

export const loadSelectableCompanies$ = createEffect(
  (actions$ = inject(Actions), api = inject(CompanyApiService)) =>
    actions$.pipe(
      ofType(tenantActions.selectableCompaniesRequested),
      // switchMap : seule la derniere demande compte, une reponse obsolete ne
      // doit pas ecraser une plus recente.
      switchMap(() =>
        api.list().pipe(
          map((companies) =>
            tenantActions.selectableCompaniesLoaded({ companies: companies.map(toCompanyRef) }),
          ),
          catchError(() => of(tenantActions.selectableCompaniesFailed())),
        ),
      ),
    ),
  { functional: true },
);

/**
 * Le choix de societe s'applique aussi au FLUX temps reel : sans
 * `select:company`, un SUPER_ADMIN reste dans la room plateforme et recoit le
 * trafic de toutes les societes, quel que soit le selecteur.
 */
export const applyCompanyToRealtime$ = createEffect(
  (actions$ = inject(Actions), realtime = inject(RealtimeService)) =>
    actions$.pipe(
      ofType(tenantActions.companySelected, tenantActions.selectionCleared),
      tap(() => realtime.emitCompanySelection()),
    ),
  { functional: true, dispatch: false },
);
