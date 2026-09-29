import type { Signal } from '@angular/core';
import { patchState, type WritableStateSource } from '@ngrx/signals';
import { firstValueFrom, type Observable } from 'rxjs';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { NotificationService } from '@core/errors/notification.service';

/** Etat minimal d'un store qui ecrit : un verrou et le dernier echec. */
export interface MutationState {
  saving: boolean;
  failure: ApiFailure | null;
}

export const initialMutationState: MutationState = { saving: false, failure: null };

type MutableStore = WritableStateSource<MutationState> & { saving: Signal<boolean> };

/**
 * Fabrique la fonction d'ecriture d'un signalStore (a appeler dans
 * `withMethods`).
 *
 * `await mutate(api.create(cmd), (created) => patchState(...), 'Cree.')`
 *  -> `true` si le serveur a accepte ; la page ferme alors son dialogue.
 *  -> `false` en cas d'echec : `failure` est renseigne (affichable dans le
 *     dialogue) et une notification part. Jamais d'exception pour l'appelant.
 *
 * `saving` sert de verrou : une seconde ecriture pendant la premiere est
 * ignoree (double-clic).
 */
export const mutationRunner =
  (store: MutableStore, notifications: NotificationService) =>
  async <T>(request: Observable<T>, apply: (result: T) => void, success?: string): Promise<boolean> => {
    if (store.saving()) return false;
    patchState(store, { saving: true, failure: null });
    try {
      apply(await firstValueFrom(request, { defaultValue: undefined as T }));
      patchState(store, { saving: false });
      if (success) notifications.success(success);
      return true;
    } catch (error: unknown) {
      const failure = toApiFailure(error);
      patchState(store, { saving: false, failure });
      notifications.error(failure.message);
      return false;
    }
  };
