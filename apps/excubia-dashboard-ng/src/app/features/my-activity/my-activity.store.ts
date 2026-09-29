import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { pipe, switchMap, tap } from 'rxjs';
import { RepairOrdersApi } from '@domain/repair-orders/repair-orders.api';
import type { RepairOrder } from '@domain/repair-orders/repair-order.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { myActivity } from './my-activity';

interface MyActivityState {
  orders: readonly RepairOrder[];
  loading: boolean;
  failure: ApiFailure | null;
}

/**
 * Activite du technicien connecte. Une seule lecture (`GET /repair-orders`),
 * partitionnee par `myActivity` : le serveur n'a pas de filtre par personne.
 */
export const MyActivityStore = signalStore(
  withState<MyActivityState>({ orders: [], loading: false, failure: null }),
  withComputed(({ orders }, auth = inject(AuthFacade)) => ({
    activity: computed(() => myActivity(orders(), auth.user()?.id ?? null)),
  })),
  withMethods((store, api = inject(RepairOrdersApi)) => ({
    load: rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { loading: true, failure: null })),
        switchMap(() =>
          api.list().pipe(
            tapResponse({
              next: (orders) => patchState(store, { orders, loading: false }),
              error: (error: unknown) => patchState(store, { loading: false, failure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      store.load(inject(Store).select(selectActiveCompanyId));
    },
  }),
);
