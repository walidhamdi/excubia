import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { pipe, switchMap, tap } from 'rxjs';
import { PlannedStopsApi } from '@domain/planned-stops/planned-stops.api';
import {
  plannedStopPhase,
  type CreatePlannedStopCommand,
  type PlannedStop,
  type PlannedStopPhase,
} from '@domain/planned-stops/planned-stop.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

export interface PlannedStopRow {
  readonly stop: PlannedStop;
  readonly phase: PlannedStopPhase;
}

const PHASE_ORDER: Readonly<Record<PlannedStopPhase, number>> = { ONGOING: 0, UPCOMING: 1, PAST: 2 };

/**
 * Arrets planifies de la societe.
 *
 * L'endpoint ne se scope pas par `?companyId=` : pour un SUPER_ADMIN qui
 * pilote une societe, on filtre ici sur la societe de la machine. Pour les
 * autres roles le serveur a deja borne la liste.
 */
export const PlannedStopsStore = signalStore(
  withEntities<PlannedStop>(),
  withState({
    ...initialMutationState,
    loading: false,
    loaded: false,
    loadFailure: null as ApiFailure | null,
    showPast: false,
  }),
  withComputed((store, activeCompanyId = inject(Store).selectSignal(selectActiveCompanyId)) => {
    const scoped = computed(() => {
      const company = activeCompanyId();
      return company ? store.entities().filter((stop) => stop.companyId === company) : store.entities();
    });
    const rows = computed((): readonly PlannedStopRow[] => {
      const now = Date.now();
      return scoped()
        .map((stop) => ({ stop, phase: plannedStopPhase(stop, now) }))
        .sort(
          (a, b) =>
            PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] ||
            // Passes : du plus recent au plus ancien ; a venir : du plus proche au plus lointain.
            (a.phase === 'PAST'
              ? b.stop.startAt.localeCompare(a.stop.startAt)
              : a.stop.startAt.localeCompare(b.stop.startAt)),
        );
    });
    return {
      pastCount: computed(() => rows().filter((row) => row.phase === 'PAST').length),
      visibleRows: computed(() => (store.showPast() ? rows() : rows().filter((row) => row.phase !== 'PAST'))),
    };
  }),
  withMethods((store, api = inject(PlannedStopsApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);
    return {
      toggleShowPast(): void {
        patchState(store, { showPast: !store.showPast() });
      },

      load: rxMethod<unknown>(
        pipe(
          tap(() => patchState(store, { loading: true, loadFailure: null })),
          switchMap(() =>
            api.list().pipe(
              tapResponse({
                next: (stops) => patchState(store, setAllEntities([...stops]), { loading: false, loaded: true }),
                error: (error: unknown) =>
                  patchState(store, { loading: false, loaded: true, loadFailure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      ),

      async create(command: CreatePlannedStopCommand): Promise<boolean> {
        return mutate(api.create(command), (stop) => patchState(store, addEntity(stop)), 'Arrêt planifié.');
      },

      async remove(id: string): Promise<boolean> {
        return mutate(api.remove(id), () => patchState(store, removeEntity(id)), 'Arrêt supprimé.');
      },

      clearFailure(): void {
        patchState(store, { failure: null });
      },
    };
  }),
  withHooks({
    onInit(store) {
      store.load(inject(Store).select(selectActiveCompanyId));
    },
  }),
);
