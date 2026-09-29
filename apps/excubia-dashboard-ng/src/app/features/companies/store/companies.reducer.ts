import { createEntityAdapter, type EntityState } from '@ngrx/entity';
import { createFeature, createReducer, on } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { Company, CompanyCreated } from '@domain/companies/company.model';
import { companiesActions } from './companies.actions';

/**
 * Adaptateur d'entites : la collection est normalisee (`ids` + `entities`), ce
 * qui rend les mises a jour ponctuelles O(1) et supprime le besoin de
 * rechercher un element dans un tableau a chaque modification.
 */
export const companiesAdapter = createEntityAdapter<Company>({
  selectId: (company) => company.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export interface CompaniesState extends EntityState<Company> {
  readonly loading: boolean;
  readonly saving: boolean;
  readonly failure: ApiFailure | null;
  /** Derniere societe creee — sert a montrer son token d'enrolement une fois. */
  readonly lastCreated: CompanyCreated | null;
}

const initialState: CompaniesState = companiesAdapter.getInitialState({
  loading: false,
  saving: false,
  failure: null,
  lastCreated: null,
});

export const companiesFeature = createFeature({
  name: 'companies',
  reducer: createReducer(
    initialState,
    on(companiesActions.pageOpened, (state): CompaniesState => ({ ...state, loading: true, failure: null })),
    on(companiesActions.loadSucceeded, (state, { companies }): CompaniesState =>
      companiesAdapter.setAll([...companies], { ...state, loading: false }),
    ),
    on(companiesActions.loadFailed, (state, { failure }): CompaniesState => ({
      ...state,
      loading: false,
      failure,
    })),

    on(companiesActions.createSubmitted, (state): CompaniesState => ({
      ...state,
      saving: true,
      failure: null,
    })),
    on(companiesActions.createSucceeded, (state, { created }): CompaniesState =>
      companiesAdapter.upsertOne(created.company, { ...state, saving: false, lastCreated: created }),
    ),
    on(companiesActions.createFailed, (state, { failure }): CompaniesState => ({
      ...state,
      saving: false,
      failure,
    })),
    on(companiesActions.createDialogClosed, (state): CompaniesState => ({
      ...state,
      lastCreated: null,
      failure: null,
    })),
  ),
  extraSelectors: ({ selectCompaniesState }) => ({
    ...companiesAdapter.getSelectors(selectCompaniesState),
  }),
});
