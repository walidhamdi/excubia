import { inject } from '@angular/core';
import { patchState, signalStore, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { type Observable, filter, map, pipe, switchMap, tap } from 'rxjs';
import { JetsonsApi } from '@domain/jetsons/jetsons.api';
import type {
  Jetson,
  JetsonAssignment,
  JetsonCommand,
  JetsonCommandResult,
  JetsonPresence,
  JetsonSensorReport,
} from '@domain/jetsons/jetsons.model';
import type { JetsonPresenceDto } from '@domain/jetsons/jetsons.dto';
import { toJetsonPresence } from '@domain/jetsons/jetsons.mapper';
import { RealtimeService } from '@core/realtime/realtime.service';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';

interface JetsonDetailState {
  jetson: Jetson | null;
  loading: boolean;
  loadFailure: ApiFailure | null;
  sensors: JetsonSensorReport | null;
  sensorsLoading: boolean;
  sensorsFailure: ApiFailure | null;
  history: readonly JetsonAssignment[] | null;
  historyLoading: boolean;
  historyFailure: ApiFailure | null;
  commandResult: JetsonCommandResult | null;
}

const initialState: JetsonDetailState = {
  jetson: null,
  loading: false,
  loadFailure: null,
  sensors: null,
  sensorsLoading: false,
  sensorsFailure: null,
  history: null,
  historyLoading: false,
  historyFailure: null,
  commandResult: null,
};

/**
 * Detail d'un boitier. Capteurs et historique ne sont lus qu'a l'ouverture de
 * leur onglet : la plupart des visites ne servent qu'a renommer ou affecter.
 */
export const JetsonDetailStore = signalStore(
  withState({ ...initialMutationState, ...initialState }),
  withMethods(
    (
      store,
      api = inject(JetsonsApi),
      notifications = inject(NotificationService),
      liveMachines = inject(LiveMachinesStore),
    ) => {
      const mutate = mutationRunner(store, notifications);

      /**
       * Ecriture qui renvoie le boitier. Capteurs et historique dependent de
       * l'affectation : on les invalide, l'onglet les relira. Les machines
       * touchees sont relues une a une pour que la colonne « boîtier » des
       * autres ecrans suive sans recharger le parc.
       */
      const write = async (request: Observable<Jetson>, success: string): Promise<boolean> => {
        const before = store.jetson()?.machine?.id ?? null;
        return mutate(
          request,
          (jetson) => {
            patchState(store, { jetson, sensors: null, history: null });
            for (const machineId of new Set([before, jetson.machine?.id ?? null])) {
              if (machineId) liveMachines.refreshMachine(machineId);
            }
          },
          success,
        );
      };

      const current = (): Jetson | null => store.jetson();

      return {
        load: rxMethod<string>(
          pipe(
            filter((id) => !!id),
            tap(() => patchState(store, { ...initialState, loading: true })),
            switchMap((id) =>
              api.get(id).pipe(
                tapResponse({
                  next: (jetson) => patchState(store, { jetson, loading: false }),
                  error: (error: unknown) => patchState(store, { loading: false, loadFailure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        loadSensors: rxMethod<string>(
          pipe(
            tap(() => patchState(store, { sensorsLoading: true, sensorsFailure: null })),
            switchMap((id) =>
              api.sensors(id).pipe(
                tapResponse({
                  next: (sensors) => patchState(store, { sensors, sensorsLoading: false }),
                  error: (error: unknown) =>
                    patchState(store, { sensorsLoading: false, sensorsFailure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        loadHistory: rxMethod<string>(
          pipe(
            tap(() => patchState(store, { historyLoading: true, historyFailure: null })),
            switchMap((id) =>
              api.history(id).pipe(
                tapResponse({
                  next: (history) => patchState(store, { history, historyLoading: false }),
                  error: (error: unknown) =>
                    patchState(store, { historyLoading: false, historyFailure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        async rename(label: string): Promise<boolean> {
          const jetson = current();
          return jetson ? write(api.rename(jetson.id, label), 'Boîtier renommé.') : false;
        },

        async allocate(companyId: string | null): Promise<boolean> {
          const jetson = current();
          return jetson
            ? write(api.allocate(jetson.id, companyId), companyId ? 'Boîtier alloué.' : 'Boîtier renvoyé au pool plateforme.')
            : false;
        },

        async bind(machineId: string): Promise<boolean> {
          const jetson = current();
          return jetson ? write(api.bind(jetson.id, machineId), 'Boîtier affecté à la machine.') : false;
        },

        async unbind(): Promise<boolean> {
          const jetson = current();
          return jetson ? write(api.unbind(jetson.id), 'Boîtier détaché.') : false;
        },

        async remove(): Promise<boolean> {
          const jetson = current();
          if (!jetson) return false;
          const machineId = jetson.machine?.id ?? null;
          return mutate(
            api.remove(jetson.id),
            () => {
              if (machineId) liveMachines.refreshMachine(machineId);
            },
            'Boîtier retiré de la flotte.',
          );
        },

        /** La reponse du serveur est affichee telle quelle — jamais un faux succes. */
        async command(command: JetsonCommand): Promise<boolean> {
          const jetson = current();
          if (!jetson) return false;
          patchState(store, { commandResult: null });
          return mutate(api.command(jetson.id, command), (commandResult) => patchState(store, { commandResult }));
        },

        /** Presence poussee en temps reel, appliquee au boitier affiche. */
        applyPresence: rxMethod<JetsonPresence>(
          tap(({ id, online, lastSignalAt }) => {
            const jetson = store.jetson();
            if (jetson?.id === id) patchState(store, { jetson: { ...jetson, online, lastSignalAt } });
          }),
        ),
      };
    },
  ),
  withHooks({
    onInit(store) {
      store.applyPresence(inject(RealtimeService).on<JetsonPresenceDto>('jetson:presence').pipe(map(toJetsonPresence)));
    },
  }),
);
