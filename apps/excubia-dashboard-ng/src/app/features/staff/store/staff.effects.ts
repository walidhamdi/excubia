import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, concatMap, exhaustMap, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { StaffApiService } from '@domain/staff/staff-api.service';
import { ZoneApiService } from '@domain/zones/zone-api.service';
import { NotificationService } from '@core/errors/notification.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { tenantActions } from '@core/state/tenant/tenant.actions';
import { staffActions } from './staff.actions';

export const loadStaff$ = createEffect(
  (actions$ = inject(Actions), api = inject(StaffApiService), zones = inject(ZoneApiService)) =>
    actions$.pipe(
      ofType(staffActions.pageOpened, staffActions.reloadRequested),
      switchMap(() =>
        forkJoin({
          members: api.list(),
          // Le referentiel ne sert qu'a proposer des libelles : son echec ne
          // doit pas vider la liste du personnel.
          zoneNames: zones.list().pipe(
            map((list) => list.map((zone) => zone.name)),
            catchError(() => of([] as string[])),
          ),
        }).pipe(
          map(({ members, zoneNames }) => staffActions.loadSucceeded({ members, zoneNames })),
          catchError((error: unknown) => of(staffActions.loadFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const reloadOnCompanySwitch$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(tenantActions.companySelected),
      map(() => staffActions.reloadRequested()),
    ),
  { functional: true },
);

export const createStaffMember$ = createEffect(
  (actions$ = inject(Actions), api = inject(StaffApiService)) =>
    actions$.pipe(
      ofType(staffActions.createSubmitted),
      concatMap(({ command }) =>
        api.create(command).pipe(
          map((member) => staffActions.createSucceeded({ member })),
          catchError((error: unknown) => of(staffActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const deleteStaffMember$ = createEffect(
  (actions$ = inject(Actions), api = inject(StaffApiService)) =>
    actions$.pipe(
      ofType(staffActions.deleteConfirmed),
      exhaustMap(({ id }) =>
        api.remove(id).pipe(
          map(() => staffActions.deleteSucceeded({ id })),
          catchError((error: unknown) => of(staffActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const notifyStaffOutcome$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(staffActions.createSucceeded, staffActions.deleteSucceeded),
      tap((action) =>
        notifications.success(
          action.type === staffActions.deleteSucceeded.type
            ? 'Membre supprime.'
            : 'Membre du personnel cree.',
        ),
      ),
    ),
  { functional: true, dispatch: false },
);

export const notifyStaffFailure$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(staffActions.loadFailed, staffActions.writeFailed),
      // Le serveur repond 403 si l'on tente d'attribuer un role non autorise
      // (CLIENT_ADMIN ou SUPER_ADMIN) : son message est plus precis que le
      // notre.
      tap(({ failure }) => notifications.error(failure.message)),
    ),
  { functional: true, dispatch: false },
);
