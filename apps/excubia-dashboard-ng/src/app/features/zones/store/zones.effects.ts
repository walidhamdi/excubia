import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, concatMap, exhaustMap, map, of, switchMap, tap } from 'rxjs';
import { ZoneApiService } from '@core/zones/zone-api.service';
import { NotificationService } from '@core/errors/notification.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { tenantActions } from '@core/state/tenant/tenant.actions';
import { zonesActions } from './zones.actions';

export const loadZones$ = createEffect(
  (actions$ = inject(Actions), api = inject(ZoneApiService)) =>
    actions$.pipe(
      ofType(zonesActions.pageOpened, zonesActions.reloadRequested),
      // switchMap : changer de societe pendant un chargement doit annuler le
      // precedent, sinon la reponse de l'ancienne societe ecraserait la neuve.
      switchMap(() =>
        api.list().pipe(
          map((zones) => zonesActions.loadSucceeded({ zones })),
          catchError((error: unknown) => of(zonesActions.loadFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

/** Le selecteur de societe change ce qui est visible : on recharge. */
export const reloadOnCompanySwitch$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(tenantActions.companySelected),
      map(() => zonesActions.reloadRequested()),
    ),
  { functional: true },
);

export const createZone$ = createEffect(
  (actions$ = inject(Actions), api = inject(ZoneApiService)) =>
    actions$.pipe(
      ofType(zonesActions.createSubmitted),
      concatMap(({ command }) =>
        api.create(command).pipe(
          map((zone) => zonesActions.createSucceeded({ zone })),
          catchError((error: unknown) => of(zonesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const renameZone$ = createEffect(
  (actions$ = inject(Actions), api = inject(ZoneApiService)) =>
    actions$.pipe(
      ofType(zonesActions.renameSubmitted),
      concatMap(({ command }) =>
        api.rename(command).pipe(
          map((zone) => zonesActions.renameSucceeded({ zone })),
          catchError((error: unknown) => of(zonesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const deleteZone$ = createEffect(
  (actions$ = inject(Actions), api = inject(ZoneApiService)) =>
    actions$.pipe(
      ofType(zonesActions.deleteConfirmed),
      // exhaustMap : un double-clic sur Supprimer ne doit pas emettre deux
      // requetes dont la seconde echouerait en 404.
      exhaustMap(({ id }) =>
        api.remove(id).pipe(
          map(() => zonesActions.deleteSucceeded({ id })),
          catchError((error: unknown) => of(zonesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const notifyZoneOutcome$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(zonesActions.createSucceeded, zonesActions.renameSucceeded, zonesActions.deleteSucceeded),
      tap((action) => {
        if (action.type === zonesActions.deleteSucceeded.type) notifications.success('Zone supprimee.');
        else notifications.success('Zone enregistree.');
      }),
    ),
  { functional: true, dispatch: false },
);

export const notifyZoneFailure$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(zonesActions.loadFailed, zonesActions.writeFailed),
      // Cas frequent : suppression refusee (409) tant que des machines sont
      // rattachees. Le message du serveur est plus precis que tout texte
      // generique qu'on pourrait ecrire ici.
      tap(({ failure }) => notifications.error(failure.message)),
    ),
  { functional: true, dispatch: false },
);
