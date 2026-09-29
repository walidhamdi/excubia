import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { setAllEntities, setEntity, updateEntity, withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { pipe, switchMap, tap } from 'rxjs';
import { CompanyApiService } from '@domain/companies/company-api.service';
import { mergeCompanyUpdate } from '@domain/companies/company.mapper';
import type {
  Company,
  CompanyCreated,
  CreateCompanyCommand,
  UpdateCompanyCommand,
} from '@domain/companies/company.model';
import { initialMutationState, mutationRunner } from '@shared/store/mutation';
import { toApiFailure } from '@core/errors/http-failure.mapper';
import { NotificationService } from '@core/errors/notification.service';
import { TenantFacade } from '@core/state/tenant/tenant.facade';

/** Filtre nom/slug, insensible a la casse et aux accents. */
export const filterCompanies = (companies: readonly Company[], search: string): Company[] => {
  const normalize = (value: string) =>
    value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('fr');
  const term = normalize(search.trim());
  const sorted = [...companies].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return term
    ? sorted.filter((company) => normalize(company.name).includes(term) || company.slug.includes(term))
    : sorted;
};

/**
 * Etat de la page Societes (plateforme, SUPER_ADMIN).
 *
 * La liste n'est PAS scopee par societe : pas de rechargement au changement
 * de societe pilotee. En revanche toute creation ou modification rafraichit
 * le selecteur du shell, qui doit connaitre la societe sans rechargement.
 */
export const CompaniesStore = signalStore(
  withEntities<Company>(),
  withState({
    ...initialMutationState,
    loading: false,
    search: '',
    /** Derniere creation : le dialogue l'affiche (jeton d'enrolement) au lieu de se fermer. */
    lastCreated: null as CompanyCreated | null,
  }),
  withComputed(({ entities, search }) => ({
    filtered: computed(() => filterCompanies(entities(), search())),
  })),
  withMethods(
    (
      store,
      api = inject(CompanyApiService),
      notifications = inject(NotificationService),
      tenant = inject(TenantFacade),
    ) => {
      const mutate = mutationRunner(store, notifications);

      return {
        setSearch(search: string): void {
          patchState(store, { search });
        },

        /** A l'ouverture d'un dialogue : oublie l'echec et la creation precedents. */
        resetForm(): void {
          patchState(store, { failure: null, lastCreated: null });
        },

        load: rxMethod<void>(
          pipe(
            tap(() => patchState(store, { loading: true, failure: null })),
            switchMap(() =>
              api.list().pipe(
                tapResponse({
                  next: (companies) => patchState(store, setAllEntities([...companies]), { loading: false }),
                  error: (error: unknown) => patchState(store, { loading: false, failure: toApiFailure(error) }),
                }),
              ),
            ),
          ),
        ),

        async create(command: CreateCompanyCommand): Promise<boolean> {
          return mutate(
            api.create(command),
            (created) => {
              patchState(store, setEntity(created.company), { lastCreated: created });
              tenant.refreshSelectableCompanies();
            },
            `Société « ${command.name} » créée avec son administrateur.`,
          );
        },

        async update(command: UpdateCompanyCommand): Promise<boolean> {
          return mutate(
            api.update(command),
            (dto) => {
              patchState(store, setEntity(mergeCompanyUpdate(store.entityMap()[dto.id], dto)));
              tenant.refreshSelectableCompanies();
            },
            'Société modifiée.',
          );
        },

        async rotateEnrollmentToken(id: string): Promise<boolean> {
          return mutate(
            api.rotateEnrollmentToken(id),
            (enrollmentToken) => patchState(store, updateEntity({ id, changes: { enrollmentToken } })),
            "Nouveau jeton d'enrôlement généré. Reconfigurez les Jetson de cette société.",
          );
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      store.load();
    },
  }),
);
