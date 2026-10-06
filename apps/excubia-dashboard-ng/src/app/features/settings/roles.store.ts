import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { forkJoin, pipe, switchMap, tap } from 'rxjs';
import { RolesApi } from '@domain/roles/roles.api';
import type {
  AccessRole,
  CreateRoleCommand,
  PermissionCatalogue,
  SaveRoleCommand,
} from '@domain/roles/role.model';
import { summarizeRole } from '@domain/roles/role-grants';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

export interface RoleRow {
  readonly role: AccessRole;
  readonly count: number;
  readonly areas: readonly string[];
  readonly contested: number;
}

/**
 * Roles & permissions.
 *
 * `held` est la liste des permissions de l'utilisateur connecte : la matrice
 * n'ouvre que celles-la (regle anti-escalade, miroir du serveur).
 */
export const RolesStore = signalStore(
  withEntities<AccessRole>(),
  withState({
    ...initialMutationState,
    loading: false,
    loaded: false,
    loadFailure: null as ApiFailure | null,
    catalogue: null as PermissionCatalogue | null,
  }),
  withComputed(({ entities, catalogue }, auth = inject(AuthFacade)) => ({
    held: computed((): ReadonlySet<string> => new Set(auth.user()?.permissions ?? [])),
    rows: computed((): readonly RoleRow[] => {
      const current = catalogue();
      return entities().map((role) =>
        current ? { role, ...summarizeRole(role, current) } : { role, count: role.permissions.length, areas: [], contested: 0 },
      );
    }),
  })),
  withMethods((store, api = inject(RolesApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);

    const load = rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { loading: true, loadFailure: null })),
        // Ensemble : la liste sans le catalogue ne sait pas nommer les droits.
        switchMap(() =>
          forkJoin([api.list(), api.catalogue()]).pipe(
            tapResponse({
              next: ([roles, catalogue]) =>
                patchState(store, setAllEntities([...roles]), { catalogue, loading: false, loaded: true }),
              error: (error: unknown) =>
                patchState(store, { loading: false, loaded: true, loadFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    return {
      load,

      async create(command: CreateRoleCommand): Promise<boolean> {
        return mutate(api.create(command), (role) => patchState(store, addEntity(role)), 'Rôle créé.');
      },

      /** La reponse ne porte pas le nombre de titulaires : on relit la liste. */
      async update(id: string, command: SaveRoleCommand): Promise<boolean> {
        const ok = await mutate(api.update(id, command), () => undefined, 'Rôle enregistré.');
        if (ok) load(null);
        return ok;
      },

      async reset(id: string): Promise<boolean> {
        const ok = await mutate(api.reset(id), () => undefined, 'Permissions par défaut rétablies.');
        if (ok) load(null);
        return ok;
      },

      async remove(id: string): Promise<boolean> {
        return mutate(api.remove(id), () => patchState(store, removeEntity(id)), 'Rôle supprimé.');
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
