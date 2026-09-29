import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { setAllEntities, updateEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { debounceTime, merge, pipe, switchMap, tap } from 'rxjs';
import { ValidationsApi } from '@domain/validations/validations.api';
import type { AnswerCommand, ValidationRequest, ValidationTab } from '@domain/validations/validation.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import type { ApiFailure } from '@core/models/api-failure.model';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { RealtimeService } from '@core/realtime/realtime.service';
import { ValidationInbox } from '@core/realtime/validation-inbox.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { countByStatus, filterByTab, isAnswerable } from './validation-view';

/** Les reponses arrivent souvent en rafale (plusieurs destinataires, mobile) : une relecture par seconde suffit. */
const LIVE_DEBOUNCE_MS = 1000;

export interface ValidationRow {
  readonly request: ValidationRequest;
  readonly answerable: boolean;
}

/**
 * Demandes de validation.
 *
 * Deux lectures selon les droits : la vue societe (`validation:read-all`) ou
 * ma file (`?assignedToMe`). Le temps reel ne transporte pas la demande
 * complete (ni ses destinataires dans tous les cas) : on RELIT la liste,
 * debouncee, tant que la page est ouverte — l'abonnement meurt avec le store.
 */
export const ValidationsStore = signalStore(
  withEntities<ValidationRequest>(),
  withState({
    ...initialMutationState,
    loading: false,
    loaded: false,
    loadFailure: null as ApiFailure | null,
    tab: 'PENDING' as ValidationTab,
    answeringId: null as string | null,
    failedAnswerId: null as string | null,
  }),
  withComputed((store, permissions = inject(PermissionService), auth = inject(AuthFacade)) => {
    const companyView = permissions.can('validation:read-all');
    const canAnswer = permissions.can('validation:answer');
    return {
      companyView,
      counts: computed(() => countByStatus(store.entities())),
      rows: computed((): readonly ValidationRow[] => {
        const context = { companyView: companyView(), canAnswer: canAnswer(), userId: auth.user()?.id ?? null };
        return filterByTab(store.entities(), store.tab()).map((request) => ({
          request,
          answerable: isAnswerable(request, context),
        }));
      }),
    };
  }),
  withMethods(
    (
      store,
      api = inject(ValidationsApi),
      notifications = inject(NotificationService),
      inbox = inject(ValidationInbox),
    ) => {
      const mutate = mutationRunner(store, notifications);

      return {
        setTab(tab: ValidationTab): void {
          patchState(store, { tab });
        },

        load: rxMethod<unknown>(
          pipe(
            tap(() => patchState(store, { loading: true, loadFailure: null })),
            switchMap(() =>
              (store.companyView() ? api.listCompany() : api.listMine()).pipe(
                tapResponse({
                  next: (requests) =>
                    patchState(store, setAllEntities([...requests]), { loading: false, loaded: true }),
                  error: (error: unknown) =>
                    patchState(store, { loading: false, loaded: true, loadFailure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        async answer(id: string, command: AnswerCommand): Promise<boolean> {
          patchState(store, { answeringId: id, failedAnswerId: null });
          const ok = await mutate(
            api.answer(id, command),
            // La reponse ne porte pas les destinataires : on garde les notres.
            ({ targetUserIds: _omitted, ...changes }) => patchState(store, updateEntity({ id, changes })),
            'Réponse enregistrée.',
          );
          patchState(store, { answeringId: null, failedAnswerId: ok ? null : id });
          // La pastille de l'en-tete ne doit pas attendre le socket.
          if (ok) inbox.refresh();
          return ok;
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      const realtime = inject(RealtimeService);
      const live$ = merge(realtime.on('validation:new'), realtime.on('validation:answered')).pipe(
        debounceTime(LIVE_DEBOUNCE_MS),
      );
      // Premier chargement, changement de societe pilotee, et temps reel.
      store.load(merge(inject(Store).select(selectActiveCompanyId), live$));
    },
  }),
);
