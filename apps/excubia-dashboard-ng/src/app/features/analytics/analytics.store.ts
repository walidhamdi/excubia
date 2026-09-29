import { computed, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { combineLatest, filter, pipe, skip, switchMap, tap } from 'rxjs';
import { AnalyticsApi } from '@domain/analytics/analytics.api';
import type { AnalyticsKpis, KpiQuery, UserOption } from '@domain/analytics/analytics.model';
import { type AnalyticsPeriod, periodRange } from '@domain/analytics/analytics-period';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { PermissionService } from '@core/permissions/permission.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';

export interface AnalyticsFilters {
  readonly period: AnalyticsPeriod;
  readonly customFrom: Date | null;
  readonly customTo: Date | null;
  /** Libelle de zone (le serveur filtre sur le texte `Machine.zone`). */
  readonly zone: string | null;
  readonly machineId: string | null;
  readonly userId: string | null;
  readonly priority: string | null;
}

export const DEFAULT_FILTERS: AnalyticsFilters = {
  period: '30d',
  customFrom: null,
  customTo: null,
  zone: null,
  machineId: null,
  userId: null,
  priority: null,
};

/** Filtres -> requete. Les bornes glissantes sont calculees A L'ENVOI : « 7 jours » veut dire jusqu'a maintenant. */
export const toKpiQuery = (filters: AnalyticsFilters, now: Date = new Date()): KpiQuery => ({
  ...periodRange(filters.period, { from: filters.customFrom, to: filters.customTo }, now),
  zone: filters.zone,
  machineId: filters.machineId,
  userId: filters.userId,
  priority: filters.priority,
});

/**
 * Page Analytique.
 *
 * Les filtres vivent ICI (pas dans la page) : chaque changement relance la
 * lecture via `switchMap`, donc une reponse lente pour d'anciens filtres
 * n'ecrase jamais la nouvelle.
 *
 * Options des listes : machines et zones viennent du store temps reel (deja
 * charge par le tableau de bord, et `GET /machines` embarque les releves : on
 * ne le rappelle pas). Le personnel vient de `/users`, si le droit existe.
 */
export const AnalyticsStore = signalStore(
  withState({
    filters: DEFAULT_FILTERS,
    kpis: null as AnalyticsKpis | null,
    loading: false,
    failure: null as ApiFailure | null,
    users: [] as readonly UserOption[],
  }),
  withComputed(({ filters }, live = inject(LiveMachinesStore)) => ({
    zoneOptions: computed(() =>
      [
        ...new Set(
          live
            .machines()
            .map((m) => m.zone?.name)
            .filter((name): name is string => !!name),
        ),
      ]
        .sort((a, b) => a.localeCompare(b, 'fr'))
        .map((name) => ({ label: name, value: name })),
    ),
    /** Restreintes a la zone choisie : proposer une machine hors zone donnerait un resultat vide. */
    machineOptions: computed(() => {
      const zone = filters().zone;
      return live
        .machines()
        .filter((m) => !zone || m.zone?.name === zone)
        .map((m) => ({ label: m.name, value: m.id }));
    }),
    hasEntityFilter: computed(() => {
      const f = filters();
      return !!(f.zone || f.machineId || f.userId || f.priority);
    }),
  })),
  withMethods((store, api = inject(AnalyticsApi), live = inject(LiveMachinesStore)) => {
    /** Efface zone, machine, personne et priorite ; garde la periode. */
    const clearEntityFilters = (): void => {
      if (!store.hasEntityFilter()) return;
      const { period, customFrom, customTo } = store.filters();
      patchState(store, { filters: { ...DEFAULT_FILTERS, period, customFrom, customTo } });
    };

    return {
      clearEntityFilters,

      setFilter<K extends keyof AnalyticsFilters>(key: K, value: AnalyticsFilters[K]): void {
        const next = { ...store.filters(), [key]: value ?? null };
        // Changer de zone invalide une machine choisie hors de cette zone.
        if (key === 'zone' && next.machineId && value) {
          const machine = live.byId()[next.machineId];
          if (machine?.zone?.name !== value) next.machineId = null;
        }
        patchState(store, { filters: next });
      },

      load: rxMethod<unknown>(
        pipe(
          tap(() => patchState(store, { loading: true, failure: null })),
          switchMap(() =>
            api.kpis(toKpiQuery(store.filters())).pipe(
              tapResponse({
                next: (kpis) => patchState(store, { kpis, loading: false }),
                error: (error: unknown) =>
                  patchState(store, { loading: false, failure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      ),

      /** Autre societe : zone, machine et personne choisies n'y existent pas. */
      clearOnCompanyChange: rxMethod<unknown>(
        pipe(
          skip(1),
          tap(() => clearEntityFilters()),
        ),
      ),

      loadUsers: rxMethod<unknown>(
        pipe(
          switchMap(() =>
            api.users().pipe(
              tapResponse({
                next: (users) => patchState(store, { users }),
                // Filtre secondaire : son echec ne doit pas bloquer la page.
                error: () => patchState(store, { users: [] }),
              }),
            ),
          ),
        ),
      ),
    };
  }),
  withHooks({
    onInit(store) {
      inject(LiveMachinesStore).ensureLoaded();
      const company$ = inject(Store).select(selectActiveCompanyId);

      store.clearOnCompanyChange(company$);
      store.load(combineLatest([company$, toObservable(store.filters)]));

      const canReadUsers = inject(PermissionService).can('user:read');
      store.loadUsers(company$.pipe(filter(() => canReadUsers())));
    },
  }),
);
