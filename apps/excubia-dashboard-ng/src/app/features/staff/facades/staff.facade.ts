import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import type { CreateStaffMemberCommand } from '@domain/staff/staff-member.model';
import { staffActions } from '../store/staff.actions';
import { staffFeature } from '../store/staff.reducer';

@Injectable()
export class StaffFacade {
  private readonly store = inject(Store);

  readonly members = this.store.selectSignal(staffFeature.selectAll);
  readonly loading = this.store.selectSignal(staffFeature.selectLoading);
  readonly saving = this.store.selectSignal(staffFeature.selectSaving);
  readonly failure = this.store.selectSignal(staffFeature.selectFailure);
  readonly zoneNames = this.store.selectSignal(staffFeature.selectZoneNames);

  load(): void {
    this.store.dispatch(staffActions.pageOpened());
  }

  create(command: CreateStaffMemberCommand): void {
    this.store.dispatch(staffActions.createSubmitted({ command }));
  }

  remove(id: string): void {
    this.store.dispatch(staffActions.deleteConfirmed({ id }));
  }
}
