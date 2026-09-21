import { createEntityAdapter, type EntityState } from '@ngrx/entity';
import { createFeature, createReducer, on } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { StaffMember } from '@core/staff/staff-member.model';
import { staffActions } from './staff.actions';

export const staffAdapter = createEntityAdapter<StaffMember>({
  selectId: (member) => member.id,
  sortComparer: (a, b) => a.name.localeCompare(b.name),
});

export interface StaffState extends EntityState<StaffMember> {
  readonly loading: boolean;
  readonly saving: boolean;
  readonly failure: ApiFailure | null;
}

const initialState: StaffState = staffAdapter.getInitialState({
  loading: false,
  saving: false,
  failure: null,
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
    on(staffActions.loadSucceeded, (state, { members }): StaffState =>
      staffAdapter.setAll([...members], { ...state, loading: false }),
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
