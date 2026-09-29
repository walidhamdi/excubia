import { createEntityAdapter, type EntityState } from '@ngrx/entity';
import { createFeature, createReducer, on } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { staffActions } from './staff.actions';

export const staffAdapter = createEntityAdapter<StaffMember>({
  selectId: (member) => member.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export interface StaffState extends EntityState<StaffMember> {
  readonly loading: boolean;
  readonly saving: boolean;
  readonly failure: ApiFailure | null;
  /** Zones de la societe, proposees a la saisie. */
  readonly zoneNames: readonly string[];
}

const initialState: StaffState = staffAdapter.getInitialState({
  loading: false,
  saving: false,
  failure: null,
  zoneNames: [],
});

export const staffFeature = createFeature({
  name: 'staff',
  reducer: createReducer(
    initialState,
    on(
      staffActions.pageOpened,
      staffActions.reloadRequested,
      (state): StaffState => ({ ...state, loading: true, failure: null }),
    ),
    on(staffActions.loadSucceeded, (state, { members, zoneNames }): StaffState =>
      staffAdapter.setAll([...members], { ...state, loading: false, zoneNames }),
    ),
    on(staffActions.loadFailed, (state, { failure }): StaffState => ({
      ...state,
      loading: false,
      failure,
    })),
    on(
      staffActions.createSubmitted,
      staffActions.deleteConfirmed,
      (state): StaffState => ({ ...state, saving: true, failure: null }),
    ),
    on(staffActions.createSucceeded, (state, { member }): StaffState =>
      staffAdapter.addOne(member, { ...state, saving: false }),
    ),
    on(staffActions.deleteSucceeded, (state, { id }): StaffState =>
      staffAdapter.removeOne(id, { ...state, saving: false }),
    ),
    on(staffActions.writeFailed, (state, { failure }): StaffState => ({
      ...state,
      saving: false,
      failure,
    })),
  ),
  extraSelectors: ({ selectStaffState }) => ({ ...staffAdapter.getSelectors(selectStaffState) }),
});
