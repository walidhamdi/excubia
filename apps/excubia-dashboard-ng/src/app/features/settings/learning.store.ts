import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { LearningApi } from '@domain/learning/learning.api';
import type { LearningMode } from '@domain/learning/learning.model';
import { LEARNING_MODE } from '@shared/labels';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { NotificationService } from '@core/errors/notification.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';

/**
 * Mode d'apprentissage par machine.
 *
 * La liste des machines vient du store temps reel (qui porte deja
 * `learningMode`) : pas de second `GET /machines`, qui embarque tous les
 * evenements. Apres un changement, on relit la seule machine concernee.
 */
export const LearningStore = signalStore(
  withState({ ...initialMutationState, busyId: null as string | null, busyMode: null as LearningMode | null, search: '' }),
  withComputed(({ search }, live = inject(LiveMachinesStore)) => ({
    loading: live.loading,
    loaded: live.loaded,
    loadFailure: live.failure,
    machines: computed(() => {
      const term = search().trim().toLocaleLowerCase('fr');
      const all = live.machines();
      return term
        ? all.filter(
            (machine) =>
              machine.name.toLocaleLowerCase('fr').includes(term) ||
              (machine.zone?.name.toLocaleLowerCase('fr').includes(term) ?? false),
          )
        : all;
    }),
    counts: computed(() => {
      const counts: Record<LearningMode, number> = { SHADOW: 0, VALIDATION: 0, ACTIVE: 0 };
      for (const machine of live.machines()) counts[machine.learningMode]++;
      return counts;
    }),
  })),
  withMethods(
    (
      store,
      api = inject(LearningApi),
      live = inject(LiveMachinesStore),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);
      return {
        setSearch(search: string): void {
          patchState(store, { search });
        },

        reload(): void {
          live.reload();
        },

        async setMode(machineId: string, mode: LearningMode, durationDays: number | null): Promise<boolean> {
          patchState(store, { busyId: machineId, busyMode: mode });
          const ok = await mutate(
            api.setMode({ machineId, mode, durationDays }),
            () => live.refreshMachine(machineId),
            `Mode « ${LEARNING_MODE[mode]?.label ?? mode} » appliqué.`,
          );
          patchState(store, { busyId: null, busyMode: null });
          return ok;
        },
      };
    },
  ),
  withHooks({
    onInit() {
      inject(LiveMachinesStore).ensureLoaded();
    },
  }),
);
