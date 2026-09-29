import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { type Observable, filter, pipe, switchMap, tap } from 'rxjs';
import { KnowledgeApi } from '@domain/knowledge/knowledge.api';
import type { KnowledgeDraft, KnowledgeEntry, KnowledgeInterventions } from '@domain/knowledge/knowledge.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';

interface KnowledgeDetailState {
  entry: KnowledgeEntry | null;
  loading: boolean;
  loadFailure: ApiFailure | null;
  interventions: KnowledgeInterventions | null;
  interventionsLoading: boolean;
  interventionsFailure: ApiFailure | null;
}

const initialState: KnowledgeDetailState = {
  entry: null,
  loading: false,
  loadFailure: null,
  interventions: null,
  interventionsLoading: false,
  interventionsFailure: null,
};

/**
 * Detail d'une fiche. Fiche et interventions sont lues EN PARALLELE, chacune
 * avec son etat : un historique lent ou en echec ne bloque pas la fiche.
 */
export const KnowledgeDetailStore = signalStore(
  withState({ ...initialMutationState, ...initialState }),
  withMethods((store, api = inject(KnowledgeApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);

    const loadInterventions = rxMethod<string>(
      pipe(
        tap(() => patchState(store, { interventionsLoading: true, interventionsFailure: null })),
        switchMap((id) =>
          api.interventions(id).pipe(
            tapResponse({
              next: (interventions) => patchState(store, { interventions, interventionsLoading: false }),
              error: (error: unknown) =>
                patchState(store, { interventionsLoading: false, interventionsFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    const loadEntry = rxMethod<string>(
      pipe(
        tap(() => patchState(store, { loading: true, loadFailure: null })),
        switchMap((id) =>
          api.get(id).pipe(
            tapResponse({
              next: (entry) => patchState(store, { entry, loading: false }),
              error: (error: unknown) => patchState(store, { loading: false, loadFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    /** Ecriture qui renvoie la fiche a jour. */
    const write = (request: (id: string) => Observable<KnowledgeEntry>, success: string): Promise<boolean> => {
      const entry = store.entry();
      return entry ? mutate(request(entry.id), (updated) => patchState(store, { entry: updated }), success) : Promise.resolve(false);
    };

    return {
      load: rxMethod<string>(
        pipe(
          filter((id) => !!id),
          tap((id) => {
            patchState(store, { ...initialState });
            loadEntry(id);
            loadInterventions(id);
          }),
        ),
      ),

      loadInterventions,

      clearFailure(): void {
        patchState(store, { failure: null });
      },

      async update(draft: KnowledgeDraft): Promise<boolean> {
        const ok = await write((id) => api.update(id, draft), 'Fiche mise à jour.');
        // Code erreur et marque determinent les interventions rattachees.
        if (ok && store.entry()) loadInterventions(store.entry()!.id);
        return ok;
      },

      async addSolution(solution: string): Promise<boolean> {
        return write((id) => api.addSolution(id, solution), 'Solution ajoutée.');
      },

      async removeSolution(index: number): Promise<boolean> {
        return write((id) => api.removeSolution(id, index), 'Solution retirée.');
      },

      async validate(validatedBy: string): Promise<boolean> {
        return write((id) => api.validate(id, validatedBy), 'Fiche validée.');
      },

      async remove(): Promise<boolean> {
        const entry = store.entry();
        return entry ? mutate(api.remove(entry.id), () => undefined, 'Fiche supprimée.') : false;
      },
    };
  }),
);
