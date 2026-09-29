import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { patchState, signalStore, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { debounceTime, filter, forkJoin, merge, pipe, switchMap, take, tap } from 'rxjs';
import { AnalyticsApi } from '@domain/analytics/analytics.api';
import type { AnalyticsKpis, RepairOrderDigest } from '@domain/analytics/analytics.model';
import { MlApi } from '@domain/ml/ml.api';
import type { MlHealth } from '@domain/ml/ml.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { PermissionService } from '@core/permissions/permission.service';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

/** Lignes de la synthese des ordres. */
export const DIGEST_SIZE = 5;
/** Fenetre du resume analytique : fixe, et annoncee a l'ecran. */
export const ANALYTICS_WINDOW_DAYS = 30;

const windowStart = (): string =>
  new Date(Date.now() - ANALYTICS_WINDOW_DAYS * 86_400_000).toISOString();

/**
 * Etat du tableau de bord HORS temps reel.
 *
 * Le temps reel (machines, mesures, releves) vient de `LiveMachinesStore`,
 * partage avec les autres ecrans ; ce store ne porte que ce que la page lit
 * par HTTP :
 *  - la synthese des ordres, rechargee 2 s apres une rafale de creations
 *    (le serveur peut en ouvrir plusieurs d'un coup : on relit une fois) ;
 *  - le resume analytique 30 jours, charge SEULEMENT quand son bloc entre a
 *    l'ecran (`requestAnalytics`, appele par le bloc `@defer`).
 */
export const DashboardStore = signalStore(
  withState({
    digest: null as RepairOrderDigest | null,
    openOrders: null as number | null,
    ordersLoading: false,
    ordersFailure: null as ApiFailure | null,
    analyticsRequested: false,
    kpis: null as AnalyticsKpis | null,
    kpisLoading: false,
    kpisFailure: null as ApiFailure | null,
    /** Null aussi en cas d'echec : la sante du modele ne bloque jamais les KPI. */
    ml: null as MlHealth | null,
  }),
  withMethods((store, api = inject(AnalyticsApi), mlApi = inject(MlApi)) => ({
    loadOrders: rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { ordersLoading: true, ordersFailure: null })),
        switchMap(() =>
          forkJoin({
            digest: api.repairOrderDigest(DIGEST_SIZE),
            open: api.openRepairOrderCount(),
          }).pipe(
            tapResponse({
              next: ({ digest, open }) =>
                patchState(store, { digest, openOrders: open, ordersLoading: false }),
              error: (error: unknown) =>
                patchState(store, { ordersLoading: false, ordersFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    ),

    requestAnalytics(): void {
      if (!store.analyticsRequested()) patchState(store, { analyticsRequested: true });
    },

    loadKpis: rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { kpisLoading: true, kpisFailure: null })),
        switchMap(() =>
          api
            .kpis({
              from: windowStart(),
              to: null,
              zone: null,
              machineId: null,
              userId: null,
              priority: null,
            })
            .pipe(
              tapResponse({
                next: (kpis) => patchState(store, { kpis, kpisLoading: false }),
                error: (error: unknown) =>
                  patchState(store, { kpisLoading: false, kpisFailure: toApiFailure(error) }),
              }),
            ),
        ),
      ),
    ),

    loadMl: rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { ml: null })),
        switchMap(() =>
          mlApi.health(windowStart()).pipe(
            tapResponse({
              next: (ml) => patchState(store, { ml }),
              error: () => patchState(store, { ml: null }),
            }),
          ),
        ),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      const company$ = inject(Store).select(selectActiveCompanyId);
      const permissions = inject(PermissionService);
      const auth = inject(AuthFacade);
      const canReadOrders = permissions.can('ticket:read');
      const canReadAnalytics = permissions.can('analytics:read');

      store.loadOrders(
        merge(company$, inject(LiveMachinesStore).ticketCreated$.pipe(debounceTime(2000))).pipe(
          filter(() => canReadOrders()),
        ),
      );

      // Rien n'est demande avant que le bloc soit visible ; ensuite, on suit
      // la societe pilotee comme le reste de l'ecran.
      const analytics$ = toObservable(store.analyticsRequested).pipe(
        filter(Boolean),
        take(1),
        switchMap(() => company$),
        filter(() => canReadAnalytics()),
      );
      store.loadKpis(analytics$);
      // Sante du modele : question de PLATEFORME (choix et promotion du
      // modele), sans objet pour un client — reservee au SUPER_ADMIN, comme
      // dans la version React. Requete separee : son echec n'efface pas les KPI.
      store.loadMl(analytics$.pipe(filter(() => auth.isSuperAdmin())));
    },
  }),
);
