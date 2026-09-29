import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { catchError, concatMap, exhaustMap, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { MachineApiService } from '@domain/machines/machine-api.service';
import { ZoneApiService } from '@domain/zones/zone-api.service';
import { StaffApiService } from '@domain/staff/staff-api.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { NotificationService } from '@core/errors/notification.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { toMachine } from '@domain/machines/machine.mapper';
import type { MachineDto } from '@domain/machines/machine.dto';
import { tenantActions } from '@core/state/tenant/tenant.actions';
import { machinesActions } from './machines.actions';

export const loadMachines$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.pageOpened, machinesActions.reloadRequested),
      switchMap(() =>
        api.list().pipe(
          map((machines) => machinesActions.loadSucceeded({ machines })),
          catchError((error: unknown) => of(machinesActions.loadFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

/**
 * Referentiels d'affectation charges en parallele de la liste.
 *
 * `forkJoin` : les deux sont necessaires ensemble pour ouvrir la boite
 * d'affectation, et les enchainer doublerait inutilement la latence. Un echec
 * n'est pas bloquant — la page reste utilisable sans les listes d'affectation.
 */
export const loadReferences$ = createEffect(
  (actions$ = inject(Actions), zoneApi = inject(ZoneApiService), staffApi = inject(StaffApiService)) =>
    actions$.pipe(
      ofType(machinesActions.pageOpened, machinesActions.reloadRequested),
      switchMap(() =>
        forkJoin({
          zones: zoneApi.list().pipe(catchError(() => of([]))),
          technicians: staffApi.list().pipe(catchError(() => of([]))),
        }).pipe(map(({ zones, technicians }) => machinesActions.referencesLoaded({ zones, technicians }))),
      ),
    ),
  { functional: true },
);

export const reloadOnCompanySwitch$ = createEffect(
  (actions$ = inject(Actions)) =>
    actions$.pipe(
      ofType(tenantActions.companySelected),
      map(() => machinesActions.reloadRequested()),
    ),
  { functional: true },
);

export const createMachine$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.createSubmitted),
      concatMap(({ command }) =>
        api.create(command).pipe(
          map((machine) => machinesActions.createSucceeded({ machine })),
          catchError((error: unknown) => of(machinesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const assignZone$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.zoneAssignmentSubmitted),
      concatMap(({ command }) =>
        api.assignZone(command).pipe(
          map((machine) => machinesActions.zoneAssignmentSucceeded({ machine })),
          catchError((error: unknown) => of(machinesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const assignTechnician$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.technicianAssigned),
      concatMap(({ command }) =>
        api.assignTechnician(command).pipe(
          map((technicians) =>
            machinesActions.technicianAssignmentSucceeded({ machineId: command.machineId, technicians }),
          ),
          catchError((error: unknown) => of(machinesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const unassignTechnician$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.technicianUnassigned),
      concatMap(({ command }) =>
        api.unassignTechnician(command).pipe(
          map((technicians) =>
            machinesActions.technicianAssignmentSucceeded({ machineId: command.machineId, technicians }),
          ),
          catchError((error: unknown) => of(machinesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

export const deleteMachine$ = createEffect(
  (actions$ = inject(Actions), api = inject(MachineApiService)) =>
    actions$.pipe(
      ofType(machinesActions.deleteConfirmed),
      exhaustMap(({ id }) =>
        api.remove(id).pipe(
          map(() => machinesActions.deleteSucceeded({ id })),
          catchError((error: unknown) => of(machinesActions.writeFailed({ failure: toApiFailure(error) }))),
        ),
      ),
    ),
  { functional: true },
);

/**
 * Temps reel -> Store.
 *
 * Ce branchement n'est sur QUE parce que la passerelle authentifie desormais
 * la connexion et n'emet que vers la room de la societe : avant cela, un
 * broadcast global aurait injecte ici les machines d'autres societes.
 */
export const machineUpdatesFromRealtime$ = createEffect(
  (realtime = inject(RealtimeService)) =>
    realtime
      .on<MachineDto>('machine:update')
      .pipe(map((dto) => machinesActions.machineChangedRemotely({ machine: toMachine(dto) }))),
  { functional: true },
);

export const notifyMachineOutcome$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(
        machinesActions.zoneAssignmentSucceeded,
        machinesActions.technicianAssignmentSucceeded,
        machinesActions.deleteSucceeded,
      ),
      tap((action) =>
        notifications.success(
          action.type === machinesActions.deleteSucceeded.type
            ? 'Machine supprimee.'
            : 'Affectation enregistree.',
        ),
      ),
    ),
  { functional: true, dispatch: false },
);

export const notifyMachineFailure$ = createEffect(
  (actions$ = inject(Actions), notifications = inject(NotificationService)) =>
    actions$.pipe(
      ofType(machinesActions.loadFailed, machinesActions.writeFailed),
      // Cas typique : 400 quand la zone visee appartient a une autre societe.
      // Le message du serveur nomme precisement le probleme.
      tap(({ failure }) => notifications.error(failure.message)),
    ),
  { functional: true, dispatch: false },
);
