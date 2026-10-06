import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import {
  catchError,
  concatMap,
  debounceTime,
  filter,
  forkJoin,
  from,
  map,
  merge,
  of,
  pipe,
  switchMap,
  tap,
  toArray,
  type Observable,
} from 'rxjs';
import { RepairOrdersApi } from '@domain/repair-orders/repair-orders.api';
import { UploadsApi } from '@domain/uploads/uploads.api';
import { EscalationApi } from '@domain/escalation/escalation.api';
import type { EscalationStatus } from '@domain/escalation/escalation.model';
import { RealtimeService } from '@core/realtime/realtime.service';
import { StaffApiService } from '@domain/staff/staff-api.service';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { pickKnowledgeSuggestion, previousFixesFor } from '@domain/repair-orders/repair-order.mapper';
import type {
  EscalationNotice,
  KnowledgeSuggestion,
  PreviousFix,
  RepairOrder,
  ResolveCommand,
} from '@domain/repair-orders/repair-order.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { PermissionService } from '@core/permissions/permission.service';
import { initialMutationState, mutationRunner, type MutationState } from '@shared/store/mutation';
import { buildTimeline } from './repair-order-view';

export interface ResolveSubmission {
  readonly command: ResolveCommand;
  readonly photos: readonly File[];
  readonly audio: File | null;
}

interface DetailState extends MutationState {
  orderId: string | null;
  order: RepairOrder | null;
  loading: boolean;
  loadFailure: ApiFailure | null;
  notFound: boolean;
  notices: readonly EscalationNotice[];
  /** Etat vivant de l'echelle. Null = indisponible (erreur, aucune regle). */
  escalation: EscalationStatus | null;
  knowledge: KnowledgeSuggestion | null;
  fixes: readonly PreviousFix[];
  extrasLoading: boolean;
  users: readonly StaffMember[];
  usersLoading: boolean;
}

const initialState: DetailState = {
  ...initialMutationState,
  orderId: null,
  order: null,
  loading: false,
  loadFailure: null,
  notFound: false,
  notices: [],
  escalation: null,
  knowledge: null,
  fixes: [],
  extrasLoading: false,
  users: [],
  usersLoading: false,
};

/**
 * Detail d'UN ordre : on ne charge que lui et ses annexes, jamais la liste.
 *
 * Les annexes (escalade, fiche, historique) sont best effort et chargees
 * APRES l'ordre : l'ecran s'affiche des que l'essentiel est la, et une annexe
 * refusee (permission absente, 404) laisse simplement sa section vide.
 */
export const RepairOrderDetailStore = signalStore(
  withState<DetailState>(initialState),
  withComputed(({ order, notices }) => ({
    timeline: computed(() => {
      const current = order();
      return current ? buildTimeline(current, notices()) : [];
    }),
  })),
  withMethods(
    (
      store,
      api = inject(RepairOrdersApi),
      uploads = inject(UploadsApi),
      escalationApi = inject(EscalationApi),
      staff = inject(StaffApiService),
      permissions = inject(PermissionService),
      notifications = inject(NotificationService),
    ) => {
      const mutate = mutationRunner(store, notifications);
      const canReadEscalation = permissions.can('escalation:read');
      const canReadKnowledge = permissions.can('knowledge:read');

      const escalationOf = (orderId: string) =>
        escalationApi.ticketStatus(orderId).pipe(catchError(() => of(null)));

      /** Panneau d'escalade seul : un evenement temps reel ne recharge pas tout l'ordre. */
      const refreshEscalation = rxMethod<string>(
        pipe(
          switchMap((orderId) => escalationOf(orderId)),
          tap((escalation) => patchState(store, { escalation })),
        ),
      );

      const loadExtras = rxMethod<RepairOrder>(
        pipe(
          tap(() => patchState(store, { extrasLoading: true })),
          switchMap((order) =>
            forkJoin({
              escalation: escalationOf(order.id),
              notices: canReadEscalation()
                ? api.escalationHistory(order.id).pipe(catchError(() => of([] as readonly EscalationNotice[])))
                : of([] as readonly EscalationNotice[]),
              knowledge:
                order.errorCode && canReadKnowledge()
                  ? api.knowledgeFor(order.errorCode).pipe(
                      map((entries) => pickKnowledgeSuggestion(entries, order.machine?.type ?? null, order.machine?.brand ?? null)),
                      catchError(() => of(null)),
                    )
                  : of(null),
              fixes: order.errorCode
                ? api.faultHistory(order.machineId, 20).pipe(
                    map((history) => previousFixesFor(history, order.id, order.errorCode)),
                    catchError(() => of([] as readonly PreviousFix[])),
                  )
                : of([] as readonly PreviousFix[]),
            }),
          ),
          tap((extras) => patchState(store, { ...extras, extrasLoading: false })),
        ),
      );

      const load = rxMethod<{ id: string; silent: boolean }>(
        pipe(
          tap(({ id, silent }) => {
            if (!silent) patchState(store, { orderId: id, loading: true, loadFailure: null, notFound: false, order: null });
          }),
          switchMap(({ id }) =>
            api.get(id).pipe(
              tapResponse({
                next: (order) => {
                  patchState(store, { order, loading: false, notFound: order === null });
                  if (order) loadExtras(order);
                },
                error: (error: unknown) => patchState(store, { loading: false, loadFailure: toApiFailure(error) }),
              }),
            ),
          ),
        ),
      );

      /** Apres une action : l'ordre ET sa chronologie ont change. */
      const reload = () => {
        const id = store.orderId();
        if (id) load({ id, silent: true });
      };

      const run = async (request: Observable<unknown>, success: string): Promise<boolean> => {
        const done = await mutate(request, () => undefined, success);
        if (done) reload();
        return done;
      };

      const id = () => store.orderId() ?? '';

      return {
        load: rxMethod<string>(tap((orderId) => load({ id: orderId, silent: false }))),
        reload,
        refreshEscalation,

        loadUsers: rxMethod<void>(
          pipe(
            tap(() => patchState(store, { usersLoading: true })),
            switchMap(() =>
              staff.list().pipe(
                tapResponse({
                  next: (users) => patchState(store, { users: users.filter((user) => user.isActive), usersLoading: false }),
                  error: (error: unknown) => {
                    patchState(store, { usersLoading: false });
                    notifications.error(toApiFailure(error).message);
                  },
                }),
              ),
            ),
          ),
        ),

        accept: () => run(api.accept(id()), 'Intervention prise en charge.'),
        start: () => run(api.start(id()), 'Intervention démarrée.'),
        close: () => run(api.close(id()), 'Ordre clôturé.'),
        assign: (userId: string) => run(api.assign(id(), userId), 'Ordre affecté.'),

        /**
         * Pieces jointes televersees AVANT la cloture, l'une apres l'autre
         * (`concatMap`) : l'ordre des photos est celui du technicien, et un
         * echec arrete tout avant d'ecrire un rapport incomplet.
         */
        resolve(submission: ResolveSubmission): Promise<boolean> {
          const orderId = id();
          const photos$ = submission.photos.length
            ? from(submission.photos).pipe(
                concatMap((file) => uploads.upload('photo', file, orderId)),
                toArray(),
              )
            : of([] as string[]);
          const audio$: Observable<string | null> = submission.audio
            ? uploads.upload('audio', submission.audio, orderId)
            : of(null);
          const request = photos$.pipe(
            switchMap((photoUrls) =>
              audio$.pipe(switchMap((audioUrl) => api.resolve(orderId, submission.command, photoUrls, audioUrl))),
            ),
          );
          return run(request, 'Intervention clôturée.');
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      // L'echelle bouge sans que personne ne touche a l'ordre (rappel,
      // passage au niveau suivant, refus d'un technicien) : on suit le temps
      // reel pour CET ordre.
      const realtime = inject(RealtimeService);
      const forThisOrder = (payload: unknown): boolean => {
        const record = (payload ?? {}) as { repairOrderId?: unknown; id?: unknown };
        const id = store.orderId();
        return !!id && (record.repairOrderId === id || record.id === id);
      };
      store.refreshEscalation(
        merge(realtime.on('escalation:update'), realtime.on('repair-order:update')).pipe(
          filter(forThisOrder),
          debounceTime(300),
          map(() => store.orderId() ?? ''),
          filter(Boolean),
        ),
      );
    },
  }),
);
