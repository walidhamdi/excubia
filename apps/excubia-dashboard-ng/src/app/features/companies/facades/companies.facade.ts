import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import type { CreateCompanyCommand } from '@domain/companies/company.model';
import { companiesActions } from '../store/companies.actions';
import { companiesFeature } from '../store/companies.reducer';

/**
 * Unique interlocuteur des composants pour cette feature.
 *
 * Le Store n'est jamais injecte dans une vue : la forme du state et le nom des
 * actions restent des details internes, et un test de composant n'a qu'une
 * facade a simuler.
 */
@Injectable()
export class CompaniesFacade {
  private readonly store = inject(Store);

  readonly companies = this.store.selectSignal(companiesFeature.selectAll);
  readonly loading = this.store.selectSignal(companiesFeature.selectLoading);
  readonly saving = this.store.selectSignal(companiesFeature.selectSaving);
  readonly failure = this.store.selectSignal(companiesFeature.selectFailure);
  readonly lastCreated = this.store.selectSignal(companiesFeature.selectLastCreated);

  load(): void {
    this.store.dispatch(companiesActions.pageOpened());
  }

  create(command: CreateCompanyCommand): void {
    this.store.dispatch(companiesActions.createSubmitted({ command }));
  }

  closeCreateDialog(): void {
    this.store.dispatch(companiesActions.createDialogClosed());
  }
}
