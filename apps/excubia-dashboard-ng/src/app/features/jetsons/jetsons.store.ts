import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { removeEntity, setAllEntities, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { EMPTY, pipe, switchMap, tap } from 'rxjs';
import { JetsonsApi } from '@domain/jetsons/jetsons.api';
import type {
  AdoptJetsonCommand,
  DeclareJetsonCommand,
  DetectedJetson,
  Jetson,
} from '@domain/jetsons/jetsons.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { presentJetsonStatus } from './jetson-labels';

interface JetsonsState {
  loading: boolean;
  /** Echec de LECTURE de la flotte — distinct de `failure` (echec d'une ecriture). */
  listFailure: ApiFailure | null;
  search: string;
  detected: readonly DetectedJetson[];
  detectedLoading: boolean;
  detectedFailure: ApiFailure | null;
  /** Dernier boitier declare : son matricule s'affiche UNE fois, a flasher. */
  declared: Jetson | null;
}

const initialState: JetsonsState = {
  loading: false,
  listFailure: null,
  search: '',
  detected: [],
  detectedLoading: false,
  detectedFailure: null,
  declared: null,
};

/**
 * Flotte de boitiers + boitiers detectes non configures.
 *
 * Apres declaration ou adoption on RELIT la flotte plutot que d'inserer la
 * ligne renvoyee : selon la societe pilotee, le nouveau boitier peut ne pas
 * appartenir a la vue courante (liste = societe + pool plateforme).
 */
export const JetsonsStore = signalStore(
  withEntities<Jetson>(),
  withState({ ...initialMutationState, ...initialState }),
  withComputed(({ entities, search }) => ({
    filtered: computed(() => {
      const term = search().trim().toLocaleLowerCase('fr');
      const all = entities();
      if (!term) return all;
      return all.filter((jetson) =>
        [
          jetson.label ?? '',
          jetson.matricule,
          jetson.machine?.name ?? '',
          jetson.companyName ?? '',
          presentJetsonStatus(jetson.status).label,
        ].some((value) => value.toLocaleLowerCase('fr').includes(term)),
      );
    }),
    stats: computed(() => {
      const all = entities();
      return {
        total: all.length,
        online: all.filter((jetson) => jetson.online).length,
        bound: all.filter((jetson) => jetson.status === 'BOUND').length,
        unallocated: all.filter((jetson) => jetson.status === 'UNALLOCATED').length,
      };
    }),
  })),
  withMethods((store, api = inject(JetsonsApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);
    const canReadDetected = inject(PermissionService).can('jetson:read-detected');

    const loadDetected = rxMethod<unknown>(
      pipe(
        switchMap(() => {
          if (!canReadDetected()) return EMPTY;
          patchState(store, { detectedLoading: true, detectedFailure: null });
          return api.detected().pipe(
            tapResponse({
              next: (detected) => patchState(store, { detected, detectedLoading: false }),
              error: (error: unknown) =>
                patchState(store, { detectedLoading: false, detectedFailure: toApiFailure(error) }),
            }),
          );
        }),
      ),
    );

    const load = rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { loading: true, listFailure: null })),
        switchMap(() =>
          api.list().pipe(
            tapResponse({
              next: (jetsons) => patchState(store, setAllEntities([...jetsons]), { loading: false }),
              error: (error: unknown) => patchState(store, { loading: false, listFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    return {
      load,
      loadDetected,

      setSearch(search: string): void {
        patchState(store, { search });
      },

      clearDeclared(): void {
        patchState(store, { declared: null, failure: null });
      },

      async declare(command: DeclareJetsonCommand): Promise<boolean> {
        const ok = await mutate(api.declare(command), (declared) => patchState(store, { declared }), 'Boîtier déclaré.');
        if (ok) load(null);
        return ok;
      },

      async adopt(command: AdoptJetsonCommand): Promise<boolean> {
        const ok = await mutate(
          api.adopt(command),
          () =>
            patchState(store, {
              detected: store.detected().filter((device) => device.matricule !== command.matricule),
            }),
          'Boîtier adopté.',
        );
        if (ok) load(null);
        return ok;
      },

      /** Oublie un detecte : s'il continue d'emettre, il reviendra au battement suivant. */
      async dismiss(matricule: string): Promise<boolean> {
        return mutate(
          api.dismissDetected(matricule),
          () => patchState(store, { detected: store.detected().filter((device) => device.matricule !== matricule) }),
          'Boîtier écarté de la liste.',
        );
      },

      async remove(id: string): Promise<boolean> {
        return mutate(api.remove(id), () => patchState(store, removeEntity(id)), 'Boîtier retiré de la flotte.');
      },
    };
  }),
  withHooks({
    onInit(store) {
      // Rechargement a chaque changement de societe pilotee ; les detectes
      // n'appartiennent a aucune societe, on ne les lit qu'a l'ouverture.
      store.load(inject(Store).select(selectActiveCompanyId));
      store.loadDetected(null);
    },
  }),
);
