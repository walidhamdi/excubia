import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, updateEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import {
  EMPTY,
  debounceTime,
  distinctUntilChanged,
  filter,
  fromEvent,
  interval,
  merge,
  mergeMap,
  pipe,
  skip,
  switchMap,
  tap,
} from 'rxjs';
import { RepairOrdersApi } from '@domain/repair-orders/repair-orders.api';
import type { GroupedOrdersPage, RepairOrder } from '@domain/repair-orders/repair-order.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { matchesFilters, parseListQuery, sameFilters, type OrdersListQuery } from './repair-orders-query';

/** Rafraichissement de la page visible — l'API n'emet aucun `ticket:update`. */
const POLL_INTERVAL_MS = 30_000;
/** Une rafale de creations (panne en cascade) ne declenche qu'un rechargement. */
const LIVE_DEBOUNCE_MS = 2_000;

export interface MachineOrdersEntry {
  readonly loading: boolean;
  readonly orders: readonly RepairOrder[];
  readonly failure: string | null;
}

interface ListState {
  query: OrdersListQuery;
  grouped: GroupedOrdersPage | null;
  groupedLoading: boolean;
  groupedFailure: ApiFailure | null;
  flatLoading: boolean;
  flatFailure: ApiFailure | null;
  /** Statut serveur de la liste plate chargee ; `undefined` = jamais chargee. */
  flatStatus: string | null | undefined;
  expanded: Readonly<Record<string, boolean>>;
  /** Ordres des machines depliees, conserves au repli jusqu'au prochain changement de filtres. */
  machineOrders: Readonly<Record<string, MachineOrdersEntry>>;
}

const initialState: ListState = {
  query: parseListQuery({}),
  grouped: null,
  groupedLoading: false,
  groupedFailure: null,
  flatLoading: false,
  flatFailure: null,
  flatStatus: undefined,
  expanded: {},
  machineOrders: {},
};

/**
 * Liste des ordres de reparation — vue groupee (paginee SERVEUR) et vue plate
 * (triee / filtree / paginee CLIENT).
 *
 * L'URL est la source de verite des filtres : la page lui passe la requete
 * decodee (`syncQuery`), le store ne fait que la suivre. Recharger ou partager
 * le lien redonne donc exactement le meme ecran.
 */
export const RepairOrdersStore = signalStore(
  withEntities<RepairOrder>(),
  withState<ListState>(initialState),
  withComputed(({ entities, query, expanded }) => ({
    /** Vue plate : le statut est filtre par le serveur, le reste ici, avec les regles du serveur. */
    flatRows: computed(() =>
      entities()
        .filter((order) => matchesFilters(order, query()))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    ),
    expandedKeys: computed(() => ({ ...expanded() })),
  })),
  withMethods((store, api = inject(RepairOrdersApi)) => {
    const loadGrouped = rxMethod<{ query: OrdersListQuery; silent: boolean }>(
      pipe(
        tap(({ silent }) => {
          if (!silent) patchState(store, { groupedLoading: true, groupedFailure: null });
        }),
        switchMap(({ query, silent }) =>
          api.grouped(query).pipe(
            tapResponse({
              next: (grouped) => patchState(store, { grouped, groupedLoading: false, groupedFailure: null }),
              // Un rafraichissement silencieux qui echoue garde l'ecran : on ne
              // remplace pas des donnees valides par une erreur transitoire.
              error: (error: unknown) =>
                patchState(store, silent && store.grouped() ? {} : { groupedLoading: false, groupedFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    const loadFlat = rxMethod<{ status: string | null; silent: boolean }>(
      pipe(
        tap(({ silent }) => {
          if (!silent) patchState(store, { flatLoading: true, flatFailure: null });
        }),
        switchMap(({ status, silent }) =>
          api.list(status).pipe(
            tapResponse({
              next: (orders) =>
                patchState(store, setAllEntities([...orders]), { flatLoading: false, flatFailure: null, flatStatus: status }),
              error: (error: unknown) =>
                patchState(
                  store,
                  silent && store.flatStatus() !== undefined ? {} : { flatLoading: false, flatFailure: toApiFailure(error) },
                ),
            }),
          ),
        ),
      ),
    );

    const setMachine = (machineId: string, entry: MachineOrdersEntry) =>
      patchState(store, { machineOrders: { ...store.machineOrders(), [machineId]: entry } });

    // `mergeMap` et non `switchMap` : deplier une seconde machine ne doit pas
    // annuler le chargement de la premiere.
    const loadMachine = rxMethod<{ machineId: string; silent: boolean }>(
      pipe(
        tap(({ machineId, silent }) => {
          const current = store.machineOrders()[machineId];
          if (!silent || !current) setMachine(machineId, { loading: true, orders: current?.orders ?? [], failure: null });
        }),
        mergeMap(({ machineId }) => {
          const query = store.query();
          return api.listByMachine(machineId).pipe(
            tapResponse({
              next: (orders) => {
                // Filtres changes entre-temps : cette reponse ne correspond plus a rien.
                if (!sameFilters(query, store.query())) return;
                setMachine(machineId, { loading: false, orders: orders.filter((o) => matchesFilters(o, query)), failure: null });
              },
              error: (error: unknown) =>
                setMachine(machineId, { loading: false, orders: [], failure: toApiFailure(error).message }),
            }),
          );
        }),
      ),
    );

    const refresh = (silent: boolean): void => {
      const query = store.query();
      if (query.view === 'grouped') {
        loadGrouped({ query, silent });
        for (const machineId of Object.keys(store.expanded())) loadMachine({ machineId, silent: true });
      } else {
        loadFlat({ status: query.status, silent });
      }
    };

    const applyQuery = (next: OrdersListQuery): void => {
      const previous = store.query();
      const filtersChanged = !sameFilters(previous, next);
      patchState(store, {
        query: next,
        ...(filtersChanged ? { expanded: {}, machineOrders: {} } : {}),
      });
      if (next.view === 'grouped') {
        const pageChanged = previous.page !== next.page || previous.pageSize !== next.pageSize;
        if (!store.grouped() || filtersChanged || pageChanged || previous.view !== next.view) {
          loadGrouped({ query: next, silent: false });
        }
      } else if (store.flatStatus() !== next.status) {
        loadFlat({ status: next.status, silent: false });
      }
    };

    /** Remplace un ordre partout ou il est affiche ; le retire s'il n'est plus visible. */
    const replaceOrder = (id: string, order: RepairOrder | null): void => {
      if (store.entityMap()[id]) {
        patchState(store, order ? updateEntity({ id, changes: order }) : removeEntity(id));
      }
      const machineOrders = { ...store.machineOrders() };
      for (const [machineId, entry] of Object.entries(machineOrders)) {
        if (!entry.orders.some((o) => o.id === id)) continue;
        machineOrders[machineId] = {
          ...entry,
          orders: order ? entry.orders.map((o) => (o.id === id ? order : o)) : entry.orders.filter((o) => o.id !== id),
        };
      }
      patchState(store, { machineOrders });
    };

    return {
      syncQuery: rxMethod<OrdersListQuery>(tap((query) => applyQuery(query))),

      refresh,

      toggle(machineId: string): void {
        const expanded = { ...store.expanded() };
        if (expanded[machineId]) {
          delete expanded[machineId];
          patchState(store, { expanded });
          return;
        }
        patchState(store, { expanded: { ...expanded, [machineId]: true } });
        const cached = store.machineOrders()[machineId];
        if (!cached || cached.failure) loadMachine({ machineId, silent: false });
      },

      /** Apres une action locale : on recharge CETTE ligne, pas la page. */
      refreshOne: rxMethod<string>(
        mergeMap((id) =>
          api.get(id).pipe(
            tapResponse({
              next: (order) => replaceOrder(id, order),
              error: () => undefined,
            }),
          ),
        ),
      ),

      /** Nouvel ordre annonce par le temps reel. */
      liveCreated: rxMethod<{ readonly id: string; readonly machineId: string | null }>(
        pipe(
          tap(({ machineId }) => {
            if (!machineId) return;
            // Le cache de cette machine est perime : recharge s'il est deplie, oubli sinon.
            if (store.expanded()[machineId]) {
              loadMachine({ machineId, silent: true });
            } else if (store.machineOrders()[machineId]) {
              const machineOrders = { ...store.machineOrders() };
              delete machineOrders[machineId];
              patchState(store, { machineOrders });
            }
          }),
          filter(() => store.query().view === 'flat' && store.flatStatus() !== undefined),
          mergeMap(({ id }) =>
            api.get(id).pipe(
              tapResponse({
                next: (order) => {
                  if (!order || store.entityMap()[order.id]) return;
                  if (store.flatStatus() && order.status !== store.flatStatus()) return;
                  patchState(store, addEntity(order));
                },
                error: () => undefined,
              }),
            ),
          ),
        ),
      ),

      liveGrouped: rxMethod<unknown>(
        pipe(
          filter(() => store.query().view === 'grouped'),
          debounceTime(LIVE_DEBOUNCE_MS),
          tap(() => loadGrouped({ query: store.query(), silent: true })),
        ),
      ),

      autoRefresh: rxMethod<unknown>(tap(() => refresh(true))),

      /** Changement de societe pilotee : tout ce qui est en cache appartient a l'ancienne. */
      companyChanged: rxMethod<unknown>(
        tap(() => {
          patchState(store, setAllEntities([] as RepairOrder[]), {
            grouped: null,
            flatStatus: undefined,
            expanded: {},
            machineOrders: {},
          });
          refresh(false);
        }),
      ),
    };
  }),
  withHooks({
    onInit(store) {
      // Le premier chargement vient de `syncQuery` (la page connait l'URL) ;
      // ici, seulement les changements ulterieurs de societe.
      store.companyChanged(inject(Store).select(selectActiveCompanyId).pipe(distinctUntilChanged(), skip(1)));

      const live = inject(LiveMachinesStore);
      store.liveCreated(live.ticketCreated$);
      store.liveGrouped(live.ticketCreated$);

      // Onglet cache : aucune requete. Retour sur la fenetre : on rattrape.
      store.autoRefresh(
        typeof window === 'undefined'
          ? EMPTY
          : merge(interval(POLL_INTERVAL_MS).pipe(filter(() => !document.hidden)), fromEvent(window, 'focus')),
      );
    },
  }),
);
