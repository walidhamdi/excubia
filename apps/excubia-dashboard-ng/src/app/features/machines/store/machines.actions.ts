import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type {
  AssignTechnicianCommand,
  AssignZoneCommand,
  CreateMachineCommand,
  Machine,
} from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';
import type { StaffMember } from '@domain/staff/staff-member.model';

export const machinesActions = createActionGroup({
  source: 'Machines',
  events: {
    'Page Opened': emptyProps(),
    'Reload Requested': emptyProps(),
    'Load Succeeded': props<{ machines: readonly Machine[] }>(),
    'Load Failed': props<{ failure: ApiFailure }>(),

    // Referentiels necessaires aux affectations, charges avec la page.
    'References Loaded': props<{ zones: readonly Zone[]; technicians: readonly StaffMember[] }>(),

    'Create Submitted': props<{ command: CreateMachineCommand }>(),
    'Create Succeeded': props<{ machine: Machine }>(),
    'Create Dialog Closed': emptyProps(),

    'Zone Assignment Submitted': props<{ command: AssignZoneCommand }>(),
    'Zone Assignment Succeeded': props<{ machine: Machine }>(),

    'Technician Assigned': props<{ command: AssignTechnicianCommand }>(),
    'Technician Unassigned': props<{ command: AssignTechnicianCommand }>(),
    'Technician Assignment Succeeded': props<{ machineId: string; technicians: readonly { id: string; name: string; email: string }[] }>(),

    'Delete Confirmed': props<{ id: string }>(),
    'Delete Succeeded': props<{ id: string }>(),

    'Write Failed': props<{ failure: ApiFailure }>(),

    // Emis par la passerelle temps reel, desormais cloisonnee par societe.
    'Machine Changed Remotely': props<{ machine: Machine }>(),
  },
});
