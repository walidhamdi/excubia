import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { CreateZoneCommand, RenameZoneCommand, Zone } from '@core/zones/zone.model';

export const zonesActions = createActionGroup({
  source: 'Zones',
  events: {
    'Page Opened': emptyProps(),
    'Reload Requested': emptyProps(),
    'Load Succeeded': props<{ zones: readonly Zone[] }>(),
    'Load Failed': props<{ failure: ApiFailure }>(),

    'Create Submitted': props<{ command: CreateZoneCommand }>(),
    'Create Succeeded': props<{ zone: Zone }>(),

    'Rename Submitted': props<{ command: RenameZoneCommand }>(),
    'Rename Succeeded': props<{ zone: Zone }>(),

    'Delete Confirmed': props<{ id: string }>(),
    'Delete Succeeded': props<{ id: string }>(),

    'Write Failed': props<{ failure: ApiFailure }>(),
  },
});
