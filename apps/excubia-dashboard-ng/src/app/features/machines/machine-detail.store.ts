import { computed, effect, inject, untracked } from '@angular/core';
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
import { EMPTY, catchError, filter, forkJoin, map, of, pipe, switchMap, tap } from 'rxjs';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { ApiFailure } from '@core/models/api-failure.model';
import { MachineApiService } from '@domain/machines/machine-api.service';
import { MachineDetailApi } from '@domain/machines/machine-detail.api';
import type { JetsonCamera, MachineRepairOrder } from '@domain/machines/machine-detail.model';
import { patchMachine } from '@domain/machines/machine.mapper';
import type { MachineDto } from '@domain/machines/machine.dto';
import { DowntimeApi } from '@domain/downtime/downtime.api';
import { probeWindow, resolveWindow } from '@domain/downtime/downtime.mapper';
import type {
  CurrentState,
  DowntimeSummary,
  DowntimeWindow,
  StateSpan,
} from '@domain/downtime/downtime.model';
import { EventsApi } from '@domain/events/events.api';
import type { SensorEvent } from '@domain/events/event.model';
import { OPEN_TICKET_STATUSES } from '@shared/labels';
import { mutationRunner } from '@shared/store/mutation';
import { withFocusedMachine, withMachineWrites } from './machine-store.features';
import {
  mergeSeries,
  orderSensorTypes,
  toSeriesByType,
  type SeriesByType,
  type SeriesPoint,
} from './sensor-series';

/** Releves demandes pour amorcer les courbes, tous capteurs confondus. */
const HISTORY_LIMIT = 300;
/** Releves affiches dans « Evenements recents ». */
const RECENT_EVENTS = 12;
/** Periodes au plus sur la bande de temps (borne serveur : 1000). */
const SPAN_LIMIT = 1000;

const initialDetail = {
  hours: 24,
  window: null as DowntimeWindow | null,
  summary: null as DowntimeSummary | null,
  spans: [] as readonly StateSpan[],
  downtimeLoading: false,
  downtimeFailure: null as ApiFailure | null,
  current: null as CurrentState | null,
  currentFailure: null as ApiFailure | null,
  orders: [] as readonly MachineRepairOrder[],
  ordersLoading: false,
  ordersFailure: null as ApiFailure | null,
  events: [] as readonly SensorEvent[],
  eventsLoading: false,
  eventsFailure: null as ApiFailure | null,
  series: {} as SeriesByType,
  cameras: null as readonly JetsonCamera[] | null,
  camerasFailure: false,
};

/**
 * Fiche d'une machine.
 *
 * La machine vient de `LiveMachinesStore` (etat, veille, boitier a jour en
 * temps reel). Ce store ne tient que ce que la fiche ajoute : temps d'arret,
 * ordres ouverts, releves recents, courbes. Chaque bloc echoue seul — ils
 * dependent de permissions differentes (`analytics:read`, `ticket:read`,
 * `event:read`), et un 403 sur l'un ne doit pas vider les autres.
 */
export const MachineDetailStore = signalStore(
  withFocusedMachine(),
  withMachineWrites(),
  withState(initialDetail),
  withComputed(({ machineId, events, orders, series }, live = inject(LiveMachinesStore)) => ({
    openOrders: computed(() =>
      orders().filter((order) => OPEN_TICKET_STATUSES.includes(order.status)),
    ),

    /**
     * Derniers releves : la page lue a l'ouverture, completee par ceux que le
     * socket a apportes depuis (deja coalesces a 1 Hz par LiveMachinesStore).
     */
    recentEvents: computed(
      () => {
        const id = machineId();
        const fresh = live.recentEvents().filter((event) => event.machineId === id);
        const seen = new Set<string>();
        return [...fresh, ...events()]
          .filter((event) => !seen.has(event.id) && seen.add(event.id))
          .sort((a, b) => b.at - a.at)
          .slice(0, RECENT_EVENTS);
      },
      {
        // Le flux global publie a chaque seconde ; la liste ne change que si SES releves changent.
        equal: (a, b) =>
          a.length === b.length && a.every((event, index) => event.id === b[index]?.id),
      },
    ),

    sensorTypes: computed(() => orderSensorTypes(Object.keys(series())), {
      equal: (a, b) => a.length === b.length && a.every((type, index) => type === b[index]),
    }),

    /** Flux camera : seulement en http (un flux http dans une page https est bloque) et avec une IP. */
    cameraHost: computed(() => {
      const id = machineId();
      const ip = id ? (live.machine(id)()?.jetson?.lastKnownIp ?? null) : null;
      return location.protocol === 'http:' ? ip : null;
    }),
  })),
  withMethods(
    (
      store,
      machineApi = inject(MachineApiService),
      detailApi = inject(MachineDetailApi),
      downtimeApi = inject(DowntimeApi),
      eventsApi = inject(EventsApi),
      live = inject(LiveMachinesStore),
      permissions = inject(PermissionService),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);

      /** Fusionne la reponse partielle d'une action dans la machine temps reel. */
      const applyAction = (dto: MachineDto) => {
        const current = store.machine();
        if (current) live.upsert(patchMachine(current, dto));
      };

      const loadDowntime = rxMethod<{ id: string; hours: number }>(
        pipe(
          filter(() => permissions.can('analytics:read')()),
          tap(() => patchState(store, { downtimeLoading: true, downtimeFailure: null })),
          switchMap(({ id, hours }) =>
            // Sonde d'une seule periode (la plus recemment ouverte) pour fixer
            // la borne haute, PUIS lecture de la fenetre definitive.
            downtimeApi.spans(id, probeWindow(hours, Date.now()), 1).pipe(
              map((probe) => resolveWindow(hours, probe[0] ?? null, Date.now())),
              switchMap((window) =>
                forkJoin({
                  spans: downtimeApi.spans(id, window, SPAN_LIMIT),
                  summary: downtimeApi.summary(id, window),
                }).pipe(map((result) => ({ ...result, window }))),
              ),
              tapResponse({
                next: ({ spans, summary, window }) =>
                  patchState(store, { spans, summary, window, downtimeLoading: false }),
                error: (error: unknown) =>
                  patchState(store, {
                    downtimeLoading: false,
                    downtimeFailure: toApiFailure(error),
                  }),
              }),
            ),
          ),
        ),
      );

      const loadCurrent = rxMethod<string>(
        switchMap((id) =>
          downtimeApi.current(id).pipe(
            tapResponse({
              next: (current) => patchState(store, { current, currentFailure: null }),
              error: (error: unknown) => patchState(store, { currentFailure: toApiFailure(error) }),
            }),
          ),
        ),
      );

      const loadOrders = rxMethod<string>(
        pipe(
          filter(() => permissions.can('ticket:read')()),
          tap(() => patchState(store, { ordersLoading: true, ordersFailure: null })),
          switchMap((id) =>
            detailApi.repairOrders(id).pipe(
              tapResponse({
                next: (orders) => patchState(store, { orders, ordersLoading: false }),
                error: (error: unknown) =>
                  patchState(store, { ordersLoading: false, ordersFailure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      );

      const loadEvents = rxMethod<string>(
        pipe(
          tap(() => patchState(store, { eventsLoading: true, eventsFailure: null })),
          switchMap((id) =>
            detailApi.timeline(id, 0, RECENT_EVENTS).pipe(
              tapResponse({
                next: (page) => patchState(store, { events: page.items, eventsLoading: false }),
                error: (error: unknown) =>
                  patchState(store, { eventsLoading: false, eventsFailure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      );

      /** Historique des courbes ; sans `event:read`, elles demarrent vides et se remplissent en direct. */
      const loadHistory = rxMethod<string>(
        pipe(
          filter(() => permissions.can('event:read')()),
          switchMap((id) =>
            eventsApi.recentForMachine(id, HISTORY_LIMIT).pipe(
              catchError(() => of([] as readonly SensorEvent[])),
              tap((events) => {
                const history = toSeriesByType(events);
                const merged: Record<string, readonly SeriesPoint[]> = { ...store.series() };
                for (const [type, points] of Object.entries(history)) {
                  merged[type] = mergeSeries(merged[type] ?? [], points);
                }
                patchState(store, { series: merged });
              }),
            ),
          ),
        ),
      );

      return {
        /** Point d'entree : la page le lie a son parametre de route. */
        open: rxMethod<string>(
          tap((id) => {
            patchState(store, { ...initialDetail, hours: store.hours() });
            store.focus(id);
            loadDowntime({ id, hours: store.hours() });
            loadCurrent(id);
            loadOrders(id);
            loadEvents(id);
            loadHistory(id);
          }),
        ),

        setHours(hours: number): void {
          const id = store.machineId();
          patchState(store, { hours });
          if (id) loadDowntime({ id, hours });
        },

        reloadDowntime(): void {
          const id = store.machineId();
          if (!id) return;
          loadDowntime({ id, hours: store.hours() });
          loadCurrent(id);
        },

        reloadEvents(): void {
          const id = store.machineId();
          if (id) loadEvents(id);
        },

        /** Changement d'etat mesure de CETTE machine : etat courant et repartition a relire. */
        _watchStateChanges: rxMethod<string>(
          pipe(
            filter((id) => id === store.machineId()),
            tap((id) => {
              loadCurrent(id);
              loadDowntime({ id, hours: store.hours() });
            }),
          ),
        ),

        /** Nouveaux releves du temps reel, ajoutes a la suite de l'historique. */
        _appendReadings(readings: readonly (readonly [string, SeriesPoint | null])[]): void {
          const series = store.series();
          let next: Record<string, readonly SeriesPoint[]> | null = null;
          for (const [type, reading] of readings) {
            if (!reading) continue;
            const points = series[type] ?? [];
            const last = points[points.length - 1];
            if (last && last.at >= reading.at) continue;
            next ??= { ...series };
            next[type] = mergeSeries(points, [reading]);
          }
          if (next) patchState(store, { series: next });
        },

        _loadCameras: rxMethod<string | null>(
          switchMap((host) => {
            if (!host) {
              patchState(store, { cameras: null, camerasFailure: false });
              return EMPTY;
            }
            return detailApi.cameras(host).pipe(
              tapResponse({
                next: (cameras) => patchState(store, { cameras, camerasFailure: false }),
                error: () => patchState(store, { cameras: [], camerasFailure: true }),
              }),
            );
          }),
        ),

        async reset(): Promise<boolean> {
          const id = store.machineId();
          if (!id) return false;
          return mutate(machineApi.reset(id), applyAction, 'État d’erreur acquitté.');
        },

        async wake(): Promise<boolean> {
          const id = store.machineId();
          if (!id) return false;
          return mutate(machineApi.wake(id), applyAction, 'Machine réveillée.');
        },

        async extendSleep(minutes: number): Promise<boolean> {
          const id = store.machineId();
          if (!id) return false;
          return mutate(
            machineApi.extendSleep(id, minutes),
            applyAction,
            `Veille prolongée de ${minutes} min.`,
          );
        },
      };
    },
  ),
  withHooks({
    onInit(store, live = inject(LiveMachinesStore)) {
      store._watchStateChanges(live.stateChanged$);
      store._loadCameras(store.cameraHost);

      // Courbes : un point par nouveau releve, au rythme de LiveMachinesStore
      // (1 Hz au plus, rien quand l'onglet est cache). `latest()` porte
      // l'instant de mesure, que `seriesOf()` n'a pas — sans lui, pas d'axe
      // de temps.
      effect(() => {
        const id = store.machineId();
        if (!id) return;
        const readings = store.sensorTypes().map((type) => {
          const latest = live.latest(id, type)();
          return [type, latest ? { at: latest.at, value: latest.value } : null] as const;
        });
        untracked(() => store._appendReadings(readings));
      });
    },
  }),
);
