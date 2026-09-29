import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { setAllEntities, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { pipe, switchMap, tap } from 'rxjs';
import { KnowledgeApi } from '@domain/knowledge/knowledge.api';
import {
  EMPTY_KNOWLEDGE_FILTERS,
  type KnowledgeDraft,
  type KnowledgeEntry,
  type KnowledgeFilterOptions,
  type KnowledgeFilters,
} from '@domain/knowledge/knowledge.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

interface KnowledgeState {
  loading: boolean;
  listFailure: ApiFailure | null;
  filters: KnowledgeFilters;
  options: KnowledgeFilterOptions;
}

const initialState: KnowledgeState = {
  loading: false,
  listFailure: null,
  filters: EMPTY_KNOWLEDGE_FILTERS,
  options: { brands: [], machineTypes: [] },
};

/**
 * Liste des fiches. Le FILTRAGE est fait par le serveur (parametres de
 * requete) : la base grossit avec chaque intervention, la rapatrier en
 * entier pour la filtrer ici ne tiendrait pas.
 */
export const KnowledgeStore = signalStore(
  withEntities<KnowledgeEntry>(),
  withState({ ...initialMutationState, ...initialState }),
  withComputed(({ filters }) => ({
    hasFilters: computed(() => Object.values(filters()).some((value) => !!value)),
  })),
  withMethods((store, api = inject(KnowledgeApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);

    const load = rxMethod<KnowledgeFilters>(
      pipe(
        tap(() => patchState(store, { loading: true, listFailure: null })),
        switchMap((filters) =>
          api.list(filters).pipe(
            tapResponse({
              next: (entries) => patchState(store, setAllEntities([...entries]), { loading: false }),
              error: (error: unknown) => patchState(store, { loading: false, listFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    // Options de filtre : un echec n'empeche pas la liste, on garde les precedentes.
    const loadOptions = rxMethod<unknown>(
      switchMap(() =>
        api.filterOptions().pipe(
          tapResponse({
            next: (options) => patchState(store, { options }),
            error: () => undefined,
          }),
        ),
      ),
    );

    return {
      load,
      loadOptions,

      reload(): void {
        load(store.filters());
      },

      setFilter(key: keyof KnowledgeFilters, value: string | null): void {
        patchState(store, { filters: { ...store.filters(), [key]: value?.trim() || null } });
      },

      clearFailure(): void {
        patchState(store, { failure: null });
      },

      resetFilters(): void {
        patchState(store, { filters: EMPTY_KNOWLEDGE_FILTERS });
      },

      async create(draft: KnowledgeDraft): Promise<boolean> {
        const ok = await mutate(api.create(draft), () => undefined, 'Fiche créée.');
        if (ok) {
          // La nouvelle fiche peut ne pas correspondre aux filtres : on relit.
          load(store.filters());
          loadOptions(null);
        }
        return ok;
      },
    };
  }),
  withHooks({
    onInit(store) {
      const companyId = inject(Store).selectSignal(selectActiveCompanyId);
      // Relu a chaque changement de filtre ET de societe pilotee.
      store.load(
        computed(() => {
          companyId();
          return store.filters();
        }),
      );
      store.loadOptions(companyId);
    },
  }),
);
