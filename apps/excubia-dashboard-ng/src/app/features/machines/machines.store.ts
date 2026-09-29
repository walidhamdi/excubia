import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { Store } from '@ngrx/store';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { NotificationService } from '@core/errors/notification.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { MachineApiService } from '@domain/machines/machine-api.service';
import type { CreateMachineCommand, Machine } from '@domain/machines/machine.model';
import { mutationRunner } from '@shared/store/mutation';
import { groupMachinesByZone, matchesSearch } from './machine-groups';
import { withMachineReferences, withMachineWrites } from './machine-store.features';

/**
 * Etat de la page Machines.
 *
 * Les machines ne sont PAS rechargees ici : elles viennent de
 * `LiveMachinesStore`, deja tenu a jour par le socket (statut, boitier, etat
 * mesure). Ce store n'ajoute que ce qui est propre a l'ecran : referentiels
 * d'affectation, recherche, derniere creation.
 */
export const MachinesStore = signalStore(
  withMachineReferences(),
  withMachineWrites(),
  withState({
    search: '',
    /**
     * Derniere machine creee : son matricule est la chaine a reporter sur le
     * Jetson, et la creation est la seule occasion naturelle de la presenter.
     */
    lastCreated: null as Machine | null,
  }),
  withComputed(({ search, zones }, live = inject(LiveMachinesStore)) => {
    const filtered = computed(() => {
      const term = search();
      return term
        ? live.machines().filter((machine) => matchesSearch(machine, term))
        : live.machines();
    });
    return {
      total: computed(() => live.machines().length),
      loading: computed(() => live.loading() && !live.loaded()),
      loadFailure: live.failure,
      filteredCount: computed(() => filtered().length),
      groups: computed(() => groupMachinesByZone(filtered(), zones())),
      /** Machines sur lesquelles aucun boitier n'est branche. */
      unlinkedCount: computed(
        () => live.machines().filter((machine) => machine.jetson === null).length,
      ),
    };
  }),
  withMethods(
    (
      store,
      api = inject(MachineApiService),
      live = inject(LiveMachinesStore),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);
      return {
        setSearch(search: string): void {
          patchState(store, { search });
        },

        retry(): void {
          live.reload();
        },

        /** Le dialogue reste ouvert apres succes, pour presenter le matricule genere. */
        async create(command: CreateMachineCommand): Promise<boolean> {
          return mutate(
            api.create(command),
            (machine) => {
              live.upsert(machine);
              patchState(store, { lastCreated: machine });
            },
            'Machine créée.',
          );
        },

        clearCreated(): void {
          patchState(store, { lastCreated: null, failure: null });
        },
      };
    },
  ),
  withHooks({
    onInit(store, live = inject(LiveMachinesStore)) {
      live.ensureLoaded();
      // Les referentiels suivent la societe pilotee ; le parc, lui, est
      // recharge par LiveMachinesStore.
      store.loadReferences(inject(Store).select(selectActiveCompanyId));
    },
  }),
);
