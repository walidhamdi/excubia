import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { CreateStaffMemberCommand, StaffMember } from '@domain/staff/staff-member.model';

export const staffActions = createActionGroup({
  source: 'Staff',
  events: {
    'Page Opened': emptyProps(),
    'Reload Requested': emptyProps(),
    'Load Succeeded': props<{ members: readonly StaffMember[]; zoneNames: readonly string[] }>(),
    'Load Failed': props<{ failure: ApiFailure }>(),

    'Create Submitted': props<{ command: CreateStaffMemberCommand }>(),
    'Create Succeeded': props<{ member: StaffMember }>(),

    'Delete Confirmed': props<{ id: string }>(),
    'Delete Succeeded': props<{ id: string }>(),

    'Write Failed': props<{ failure: ApiFailure }>(),
  },
});
