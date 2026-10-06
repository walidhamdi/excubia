import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { Store } from '@ngrx/store';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { catchError, debounceTime, filter, forkJoin, of, pipe, switchMap, tap } from 'rxjs';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { RealtimeService } from '@core/realtime/realtime.service';
import type { JetsonPresenceDto } from '@domain/jetsons/jetsons.dto';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { ApiFailure } from '@core/models/api-failure.model';
import { MachineDetailApi } from '@domain/machines/machine-detail.api';
import type {
  AvailableJetson,
  CreatePlannedStopCommand,
  FaultRecord,
  JetsonHealth,
  LearningStatus,
  PlannedStop,
  TimelinePage,
} from '@domain/machines/machine-detail.model';
import { sensorLabel } from '@domain/events/event.model';
import { mutationRunner } from '@shared/store/mutation';
import {
  withFocusedMachine,
  withMachineReferences,
  withMachineWrites,
} from './machine-store.features';

export const EVENTS_PAGE_SIZE = 25;

export type ConfigTab = 'general' | 'jetson' | 'events' | 'faults' | 'stops' | 'technicians';

/** Toutes les listes d'onglet valent `null` tant qu'elles n'ont pas ete demandees. */
const initialConfig = {
  learning: null as LearningStatus | null,
  health: null as JetsonHealth | null,
  healthFailure: null as ApiFailure | null,
  available: [] as readonly AvailableJetson[],
  timeline: null as TimelinePage | null,
  timelineLoading: false,
  timelineFailure: null as ApiFailure | null,
  sensorFilter: 'ALL',
  faults: null as readonly FaultRecord[] | null,
  faultsFailure: null as ApiFailure | null,
  stops: null as readonly PlannedStop[] | null,
  stopsFailure: null as ApiFailure | null,
};

/**
 * Configuration d'une machine, en onglets.
 *
 * Chaque onglet charge SES donnees a sa premiere ouverture : on n'interroge ni
 * la timeline ni les arrets planifies de quelqu'un qui vient seulement
 * rattacher un boitier.
 */
export const MachineConfigStore = signalStore(
  withFocusedMachine(),
  withMachineReferences(),
  withMachineWrites(),
  withState(initialConfig),
  withComputed(({ timeline, sensorFilter }) => ({
    /**
     * Le filtre porte sur la PAGE affichee : le serveur ne filtre pas par
     * capteur. Le compteur le dit, pour qu'on ne lise pas « 3 » comme « 3 en tout ».
     */
    filteredEvents: computed(() => {
      const items = timeline()?.items ?? [];
      const filter = sensorFilter();
      return filter === 'ALL' ? items : items.filter((event) => event.sensorType === filter);
    }),
    sensorOptions: computed(() => [
      { label: 'Tous les capteurs', value: 'ALL' },
      ...[...new Set((timeline()?.items ?? []).map((event) => event.sensorType))]
        .sort()
        .map((type) => ({ label: sensorLabel(type), value: type })),
    ]),
  })),
  withMethods(
    (
      store,
      api = inject(MachineDetailApi),
      live = inject(LiveMachinesStore),
      permissions = inject(PermissionService),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);
      const machineId = () => store.machineId() ?? '';

      const loadLearning = rxMethod<string>(
        switchMap((id) =>
          api.learningStatus(id).pipe(
            catchError(() => of(null)),
            tap((learning) => patchState(store, { learning })),
          ),
        ),
      );

      const loadJetson = rxMethod<{ id: string; companyId: string | null }>(
        switchMap(({ id, companyId }) =>
          forkJoin({
            health: api.heartbeat(id),
            available:
              companyId && permissions.can('jetson:read')()
                ? api
                    .availableJetsons(companyId)
                    .pipe(catchError(() => of([] as readonly AvailableJetson[])))
                : of([] as readonly AvailableJetson[]),
          }).pipe(
            tapResponse({
              next: ({ health, available }) =>
                patchState(store, { health, available, healthFailure: null }),
              error: (error: unknown) => patchState(store, { healthFailure: toApiFailure(error) }),
            }),
          ),
        ),
      );

      const loadTimeline = rxMethod<{ id: string; skip: number }>(
        pipe(
          tap(() => patchState(store, { timelineLoading: true, timelineFailure: null })),
          switchMap(({ id, skip }) =>
            api.timeline(id, skip, EVENTS_PAGE_SIZE).pipe(
              tapResponse({
                next: (timeline) => patchState(store, { timeline, timelineLoading: false }),
                error: (error: unknown) =>
                  patchState(store, {
                    timelineLoading: false,
                    timelineFailure: toApiFailure(error),
                  }),
              }),
            ),
          ),
        ),
      );

      const loadFaults = rxMethod<string>(
        switchMap((id) =>
          api.faultHistory(id).pipe(
            tapResponse({
              next: (faults) => patchState(store, { faults, faultsFailure: null }),
              error: (error: unknown) =>
                patchState(store, { faults: [], faultsFailure: toApiFailure(error) }),
            }),
          ),
        ),
      );

      const loadStops = rxMethod<string>(
        switchMap((id) =>
          api.plannedStops(id).pipe(
            tapResponse({
              next: (stops) => patchState(store, { stops, stopsFailure: null }),
              error: (error: unknown) =>
                patchState(store, { stops: [], stopsFailure: toApiFailure(error) }),
            }),
          ),
        ),
      );

      const reloadJetson = () => {
        live.refreshMachine(machineId());
        loadJetson({ id: machineId(), companyId: store.machine()?.companyId ?? null });
      };

      return {
        open: rxMethod<string>(
          tap((id) => {
            patchState(store, initialConfig);
            store.focus(id);
            loadLearning(id);
          }),
        ),

        /**
         * Un boitier inconnu de la liste vient de se signaler — typiquement
         * enrole par jeton pendant que l'admin a l'onglet ouvert. On ne relit
         * que si la machine attend un boitier : c'est le seul cas ou le
         * selecteur d'affectation est a l'ecran.
         */
        watchNewJetsons: rxMethod<JetsonPresenceDto>(
          pipe(
            filter(
              ({ id }) =>
                store.health()?.kind === 'no-jetson' && !store.available().some((jetson) => jetson.id === id),
            ),
            debounceTime(500),
            tap(() => loadJetson({ id: machineId(), companyId: store.machine()?.companyId ?? null })),
          ),
        ),

        /** Premiere ouverture d'un onglet : chargement de ses donnees, une fois. */
        activate(tab: ConfigTab): void {
          const id = store.machineId();
          if (!id) return;
          if (tab === 'jetson' && store.health() === null) {
            loadJetson({ id, companyId: store.machine()?.companyId ?? null });
          }
          if (tab === 'events' && store.timeline() === null) loadTimeline({ id, skip: 0 });
          if (tab === 'faults' && store.faults() === null) loadFaults(id);
          if (tab === 'stops' && store.stops() === null) loadStops(id);
        },

        loadEventsPage(skip: number): void {
          loadTimeline({ id: machineId(), skip: Math.max(0, skip) });
        },

        setSensorFilter(sensorFilter: string): void {
          patchState(store, { sensorFilter });
        },

        retryTab(tab: ConfigTab): void {
          const id = machineId();
          if (tab === 'jetson') loadJetson({ id, companyId: store.machine()?.companyId ?? null });
          if (tab === 'events') loadTimeline({ id, skip: store.timeline()?.skip ?? 0 });
          if (tab === 'faults') loadFaults(id);
          if (tab === 'stops') loadStops(id);
        },

        async bindJetson(jetsonId: string): Promise<boolean> {
          return mutate(api.bindJetson(jetsonId, machineId()), reloadJetson, 'Boîtier affecté.');
        },

        async claimJetson(code: string): Promise<boolean> {
          return mutate(api.claimJetson(code, machineId()), reloadJetson, 'Boîtier lié par code d’appairage.');
        },

        async unbindJetson(jetsonId: string): Promise<boolean> {
          return mutate(api.unbindJetson(jetsonId), reloadJetson, 'Boîtier détaché.');
        },

        async createPlannedStop(
          command: Omit<CreatePlannedStopCommand, 'machineId'>,
        ): Promise<boolean> {
          return mutate(
            api.createPlannedStop({ ...command, machineId: machineId() }),
            (stop) =>
              patchState(store, {
                stops: [...(store.stops() ?? []), stop].sort((a, b) =>
                  b.startAt.localeCompare(a.startAt),
                ),
              }),
            'Arrêt planifié.',
          );
        },

        async deletePlannedStop(stopId: string): Promise<boolean> {
          return mutate(
            api.deletePlannedStop(machineId(), stopId),
            () =>
              patchState(store, {
                stops: (store.stops() ?? []).filter((stop) => stop.id !== stopId),
              }),
            'Arrêt planifié supprimé.',
          );
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      // Zones et personnel suivent la societe pilotee, comme sur la liste.
      store.loadReferences(inject(Store).select(selectActiveCompanyId));
      store.watchNewJetsons(inject(RealtimeService).on<JetsonPresenceDto>('jetson:presence'));
    },
  }),
);
