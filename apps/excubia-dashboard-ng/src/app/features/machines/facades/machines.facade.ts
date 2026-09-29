import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import type {
  AssignTechnicianCommand,
  AssignZoneCommand,
  CreateMachineCommand,
} from '@domain/machines/machine.model';
import { machinesActions } from '../store/machines.actions';
import { machinesFeature } from '../store/machines.reducer';
import { selectMachinesByZone, selectUnlinkedMachineCount } from '../store/machines.selectors';

@Injectable()
export class MachinesFacade {
  private readonly store = inject(Store);

  readonly machines = this.store.selectSignal(machinesFeature.selectAll);
  readonly groups = this.store.selectSignal(selectMachinesByZone);
  readonly unlinkedCount = this.store.selectSignal(selectUnlinkedMachineCount);
  readonly assignableZones = this.store.selectSignal(machinesFeature.selectAssignableZones);
  readonly assignableTechnicians = this.store.selectSignal(machinesFeature.selectAssignableTechnicians);
  readonly loading = this.store.selectSignal(machinesFeature.selectLoading);
  readonly saving = this.store.selectSignal(machinesFeature.selectSaving);
  readonly failure = this.store.selectSignal(machinesFeature.selectFailure);
  readonly lastCreated = this.store.selectSignal(machinesFeature.selectLastCreated);

  load(): void {
    this.store.dispatch(machinesActions.pageOpened());
  }

  create(command: CreateMachineCommand): void {
    this.store.dispatch(machinesActions.createSubmitted({ command }));
  }

  closeCreateDialog(): void {
    this.store.dispatch(machinesActions.createDialogClosed());
  }

  assignZone(command: AssignZoneCommand): void {
    this.store.dispatch(machinesActions.zoneAssignmentSubmitted({ command }));
  }

  assignTechnician(command: AssignTechnicianCommand): void {
    this.store.dispatch(machinesActions.technicianAssigned({ command }));
  }

  unassignTechnician(command: AssignTechnicianCommand): void {
    this.store.dispatch(machinesActions.technicianUnassigned({ command }));
  }

  remove(id: string): void {
    this.store.dispatch(machinesActions.deleteConfirmed({ id }));
  }
}
