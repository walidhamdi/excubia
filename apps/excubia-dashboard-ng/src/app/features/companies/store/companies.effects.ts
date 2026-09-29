import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, concatMap, exhaustMap, map, of, tap } from 'rxjs';
import { CompanyApiService } from '@domain/companies/company-api.service';
import { NotificationService } from '@core/errors/notification.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { tenantActions } from '@core/state/tenant/tenant.actions';
import { companiesActions } from './companies.actions';

export const loadCompanies$ = createEffect(
  (actions$ = inject(Actions), api = inject(CompanyApiService)) =>
    actions$.pipe(
      ofType(companiesActions.pageOpened),
      // exhaustMap : reouvrir la page pendant un chargement ne relance rien.
      exhaustMap(() =>
        api.list().pipe(
          map((companies) => companiesActions.loadSucceeded({ companies })),
          catchError((error: unknown) => of(companiesActions.loadFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const createCompany$ = createEffect(
  (actions$ = inject(Actions), api = inject(CompanyApiService)) =>
    actions$.pipe(
      ofType(companiesActions.createSubmitted),
      // concatMap : deux creations successives doivent toutes deux aboutir, et
      // dans l'ordre — annuler la premiere perdrait une societe.
      concatMap(({ command }) =>
        api.create(command).pipe(
          map((created) => companiesActions.createSucceeded({ created })),
          catchError((error: unknown) => of(companiesActions.createFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

/**
 * Une societe creee devient immediatement pilotable : le selecteur du shell
 * doit la connaitre sans que l'utilisateur ait a recharger la page.
 */
export const refreshSelectableCompanies$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(companiesActions.createSucceeded),
      map(() => tenantActions.selectableCompaniesRequested()),
    ),
  { functional: true },
);

export const notifyCreation$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(companiesActions.createSucceeded),
      tap(({ created }) =>
        notifications.success(`Societe "${created.company.name}" creee avec son administrateur.`),
      ),
    ),
  { functional: true, dispatch: false },
);

export const notifyFailure$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(companiesActions.loadFailed, companiesActions.createFailed),
      tap(({ failure }) => notifications.error(failure.message)),
    ),
  { functional: true, dispatch: false },
);
