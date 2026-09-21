import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import type { CreateZoneCommand, RenameZoneCommand } from '@core/zones/zone.model';
import { zonesActions } from '../store/zones.actions';
import { zonesFeature } from '../store/zones.reducer';

@Injectable()
export class ZonesFacade {
  private readonly store = inject(Store);

  readonly zones = this.store.selectSignal(zonesFeature.selectAll);
  readonly loading = this.store.selectSignal(zonesFeature.selectLoading);
  readonly saving = this.store.selectSignal(zonesFeature.selectSaving);
  readonly failure = this.store.selectSignal(zonesFeature.selectFailure);

  load(): void {
    this.store.dispatch(zonesActions.pageOpened());
  }

  create(command: CreateZoneCommand): void {
    this.store.dispatch(zonesActions.createSubmitted({ command }));
  }

  rename(command: RenameZoneCommand): void {
    this.store.dispatch(zonesActions.renameSubmitted({ command }));
  }

  remove(id: string): void {
    this.store.dispatch(zonesActions.deleteConfirmed({ id }));
  }
}
