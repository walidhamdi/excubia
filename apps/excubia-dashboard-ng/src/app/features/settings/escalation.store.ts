import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { addEntity, removeEntity, setAllEntities, updateEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { pipe, switchMap, tap } from 'rxjs';
import { EscalationApi } from '@domain/escalation/escalation.api';
import type {
  AddLevelCommand,
  CoverageReport,
  CreateRuleCommand,
  EscalationRule,
  LevelCommand,
  Recipient,
  SaveRuleCommand,
} from '@domain/escalation/escalation.model';
import type { ApiFailure } from '@core/models/api-failure.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { groupRules } from './escalation-view';

/**
 * Escalade : regles, couverture du parc, destinataires possibles.
 *
 * Trois lectures INDEPENDANTES : une couverture en echec ne doit pas masquer
 * les regles, et une liste de personnel refusee (pas de `user:read`) ne doit
 * empecher ni de lire ni d'editer — seulement de choisir des destinataires.
 */
export const EscalationStore = signalStore(
  withEntities<EscalationRule>(),
  withState({
    ...initialMutationState,
    loading: false,
    loaded: false,
    loadFailure: null as ApiFailure | null,
    coverage: null as CoverageReport | null,
    coverageFailure: null as ApiFailure | null,
    recipients: [] as readonly Recipient[],
    recipientsUnavailable: false,
  }),
  withComputed(({ entities, recipients }) => ({
    groups: computed(() => groupRules(entities())),
    recipientNames: computed(() => new Map(recipients().map((recipient) => [recipient.id, recipient.name]))),
  })),
  withMethods((store, api = inject(EscalationApi), notifications = inject(NotificationService)) => {
    const mutate = mutationRunner(store, notifications);

    const loadRules = rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { loading: true, loadFailure: null })),
        switchMap(() =>
          api.listRules().pipe(
            tapResponse({
              next: (rules) => patchState(store, setAllEntities([...rules]), { loading: false, loaded: true }),
              error: (error: unknown) =>
                patchState(store, { loading: false, loaded: true, loadFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    const loadCoverage = rxMethod<unknown>(
      pipe(
        tap(() => patchState(store, { coverageFailure: null })),
        switchMap(() =>
          api.coverage().pipe(
            tapResponse({
              next: (coverage) => patchState(store, { coverage }),
              error: (error: unknown) => patchState(store, { coverage: null, coverageFailure: toApiFailure(error) }),
            }),
          ),
        ),
      ),
    );

    const loadRecipients = rxMethod<unknown>(
      switchMap(() =>
        api.listRecipients().pipe(
          tapResponse({
            next: (recipients) => patchState(store, { recipients, recipientsUnavailable: false }),
            error: () => patchState(store, { recipients: [], recipientsUnavailable: true }),
          }),
        ),
      ),
    );

    /** Une regle qui vise une machine change la couverture : on la relit apres chaque ecriture. */
    const afterWrite = () => loadCoverage(null);

    return {
      loadRules,
      loadCoverage,
      loadRecipients,

      reload(): void {
        loadRules(null);
        loadCoverage(null);
      },

      async createRule(command: CreateRuleCommand): Promise<boolean> {
        const ok = await mutate(api.createRule(command), (rule) => patchState(store, addEntity(rule)), 'Règle créée.');
        if (ok) afterWrite();
        return ok;
      },

      async updateRule(id: string, command: SaveRuleCommand): Promise<boolean> {
        const ok = await mutate(
          api.updateRule(id, command),
          (rule) => patchState(store, updateEntity({ id, changes: rule })),
          'Règle enregistrée.',
        );
        if (ok) afterWrite();
        return ok;
      },

      async deleteRule(id: string): Promise<boolean> {
        const ok = await mutate(api.deleteRule(id), () => patchState(store, removeEntity(id)), 'Règle supprimée.');
        if (ok) afterWrite();
        return ok;
      },

      // Les endpoints de niveau ne renvoient pas les destinataires : on relit
      // les regles plutot que de reconstruire l'etat a la main.
      async addLevel(command: AddLevelCommand): Promise<boolean> {
        const ok = await mutate(api.addLevel(command), () => undefined, 'Niveau ajouté.');
        if (ok) loadRules(null);
        return ok;
      },

      async updateLevel(id: string, command: LevelCommand): Promise<boolean> {
        const ok = await mutate(api.updateLevel(id, command), () => undefined, 'Niveau enregistré.');
        if (ok) loadRules(null);
        return ok;
      },

      async deleteLevel(id: string): Promise<boolean> {
        const ok = await mutate(api.deleteLevel(id), () => undefined, 'Niveau supprimé.');
        if (ok) loadRules(null);
        return ok;
      },

      clearFailure(): void {
        patchState(store, { failure: null });
      },
    };
  }),
  withHooks({
    onInit(store) {
      // Chargement initial et a chaque changement de societe pilotee.
      const company$ = inject(Store).select(selectActiveCompanyId);
      store.loadRules(company$);
      store.loadCoverage(company$);
      store.loadRecipients(company$);
    },
  }),
);
