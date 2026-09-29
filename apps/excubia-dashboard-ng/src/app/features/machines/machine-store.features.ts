import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStoreFeature,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { catchError, forkJoin, of, pipe, switchMap, tap } from 'rxjs';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { ApiFailure } from '@core/models/api-failure.model';
import { MachineApiService } from '@domain/machines/machine-api.service';
import type { AssignTechnicianCommand, AssignZoneCommand } from '@domain/machines/machine.model';
import { ZoneApiService } from '@domain/zones/zone-api.service';
import type { Zone } from '@domain/zones/zone.model';
import { StaffApiService } from '@domain/staff/staff-api.service';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';

/*
 * Briques communes aux stores de la feature (liste, fiche, configuration).
 *
 * Chaque page a son PROPRE store (fourni par la page, detruit avec elle) ;
 * ces fonctions evitent seulement d'y recopier les memes lectures et
 * ecritures. La machine elle-meme n'est jamais copiee dans un store de page :
 * elle vit dans `LiveMachinesStore`, seule source de verite temps reel, et les
 * ecritures y reportent leur resultat.
 */

/**
 * Referentiels d'affectation : zones et personnel.
 *
 * Charges ensemble (`forkJoin`) : ils servent au meme geste. Un echec, ou un
 * droit manquant, n'est pas bloquant — la page reste utilisable sans eux.
 */
export function withMachineReferences() {
  return signalStoreFeature(
    withState({ zones: [] as readonly Zone[], staff: [] as readonly StaffMember[] }),
    withComputed(({ staff }) => ({
      // Seuls les techniciens sont assignables ; le serveur refuse tout autre role en 400.
      technicians: computed(() => staff().filter((member) => member.role === 'TECHNICIAN')),
    })),
    withMethods(
      (
        store,
        zoneApi = inject(ZoneApiService),
        staffApi = inject(StaffApiService),
        permissions = inject(PermissionService),
      ) => ({
        loadReferences: rxMethod<unknown>(
          switchMap(() =>
            forkJoin({
              zones: permissions.can('zone:read')()
                ? zoneApi.list().pipe(catchError(() => of([])))
                : of([]),
              staff: permissions.can('user:read')()
                ? staffApi.list().pipe(catchError(() => of([])))
                : of([]),
            }).pipe(tap(({ zones, staff }) => patchState(store, { zones, staff }))),
          ),
        ),
      }),
    ),
  );
}

/**
 * Ecritures sur une machine existante. Le resultat est reporte dans
 * `LiveMachinesStore` en FUSION : ces endpoints ne renvoient pas toutes les
 * relations, et remplacer l'objet effacerait le boitier ou les techniciens.
 */
export function withMachineWrites() {
  return signalStoreFeature(
    withState(initialMutationState),
    withMethods(
      (
        store,
        api = inject(MachineApiService),
        live = inject(LiveMachinesStore),
        notifications = inject(NotificationService),
      ) => {
        const mutate = mutationRunner(store, notifications);
        const merge = (machineId: string, changes: object) => {
          const current = live.machine(machineId)();
          if (current) live.upsert({ ...current, ...changes });
        };

        return {
          async assignZone(command: AssignZoneCommand): Promise<boolean> {
            return mutate(
              api.assignZone(command),
              (machine) => merge(command.machineId, { zone: machine.zone }),
              'Zone affectée.',
            );
          },

          async assignTechnician(command: AssignTechnicianCommand): Promise<boolean> {
            return mutate(
              api.assignTechnician(command),
              (technicians) => merge(command.machineId, { technicians }),
              'Technicien assigné.',
            );
          },

          async unassignTechnician(command: AssignTechnicianCommand): Promise<boolean> {
            return mutate(
              api.unassignTechnician(command),
              (technicians) => merge(command.machineId, { technicians }),
              'Technicien retiré.',
            );
          },

          async remove(id: string): Promise<boolean> {
            return mutate(api.remove(id), () => live.remove(id), 'Machine supprimée.');
          },
        };
      },
    ),
  );
}

/**
 * La machine affichee par une fiche : lue dans `LiveMachinesStore`, jamais
 * via `GET /machines`. Si elle n'y est pas encore (arrivee directe par URL,
 * instantane en cours), on la lit SEULE (`GET /machines/:id`) et on l'y
 * depose — la fiche s'affiche sans attendre le parc entier.
 */
export function withFocusedMachine() {
  return signalStoreFeature(
    withState({
      machineId: null as string | null,
      machineLoading: false,
      machineFailure: null as ApiFailure | null,
    }),
    withComputed(
      ({ machineId, machineLoading, machineFailure }, live = inject(LiveMachinesStore)) => {
        const machine = computed(() => {
          const id = machineId();
          return id ? live.machine(id)() : null;
        });
        return {
          machine,
          /**
           * Introuvable : 404 du serveur, ou absente d'un instantane charge
           * (supprimee ailleurs, ou societe pilotee changee entre-temps).
           */
          missing: computed(
            () =>
              !machine() &&
              !machineLoading() &&
              (machineFailure()?.status === 404 || live.loaded()),
          ),
        };
      },
    ),
    withMethods((store, api = inject(MachineApiService), live = inject(LiveMachinesStore)) => ({
      focus: rxMethod<string>(
        pipe(
          tap((id) => {
            patchState(store, { machineId: id, machineFailure: null });
            live.ensureLoaded();
          }),
          switchMap((id) => {
            if (live.machine(id)()) {
              patchState(store, { machineLoading: false });
              return of(null);
            }
            patchState(store, { machineLoading: true });
            return api.get(id).pipe(
              tapResponse({
                next: (machine) => {
                  live.upsert(machine);
                  patchState(store, { machineLoading: false });
                },
                error: (error: unknown) =>
                  patchState(store, { machineLoading: false, machineFailure: toApiFailure(error) }),
              }),
            );
          }),
        ),
      ),
    })),
  );
}
