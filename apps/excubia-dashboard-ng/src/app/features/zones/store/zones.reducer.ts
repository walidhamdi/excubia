import { createEntityAdapter, type EntityState } from '@ngrx/entity';
import { createFeature, createReducer, on } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { Zone } from '@core/zones/zone.model';
import { zonesActions } from './zones.actions';

export const zonesAdapter = createEntityAdapter<Zone>({
  selectId: (zone) => zone.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export interface ZonesState extends EntityState<Zone> {
  readonly loading: boolean;
  readonly saving: boolean;
  readonly failure: ApiFailure | null;
}

const initialState: ZonesState = zonesAdapter.getInitialState({
  loading: false,
  saving: false,
  failure: null,
});

export const zonesFeature = createFeature({
  name: 'zones',
  reducer: createReducer(
    initialState,
    on(
      zonesActions.pageOpened,
      zonesActions.reloadRequested,
      (state): ZonesState => ({ ...state, loading: true, failure: null }),
    ),
    on(zonesActions.loadSucceeded, (state, { zones }): ZonesState =>
      zonesAdapter.setAll([...zones], { ...state, loading: false }),
    ),
    on(zonesActions.loadFailed, (state, { failure }): ZonesState => ({
      ...state,
      loading: false,
      failure,
    })),

    on(
      zonesActions.createSubmitted,
      zonesActions.renameSubmitted,
      zonesActions.deleteConfirmed,
      (state): ZonesState => ({ ...state, saving: true, failure: null }),
    ),
    on(zonesActions.createSucceeded, (state, { zone }): ZonesState =>
      zonesAdapter.addOne(zone, { ...state, saving: false }),
    ),
    on(zonesActions.renameSucceeded, (state, { zone }): ZonesState =>
      zonesAdapter.upsertOne(zone, { ...state, saving: false }),
    ),
    on(zonesActions.deleteSucceeded, (state, { id }): ZonesState =>
      zonesAdapter.removeOne(id, { ...state, saving: false }),
    ),
    on(zonesActions.writeFailed, (state, { failure }): ZonesState => ({
      ...state,
      saving: false,
      failure,
    })),
  ),
  extraSelectors: ({ selectZonesState }) => ({ ...zonesAdapter.getSelectors(selectZonesState) }),
});
