import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { tenantActions } from './tenant.actions';
import {
  selectActiveCompanyId,
  selectActiveCompanyName,
  selectRequiresCompanySelection,
  selectSelectableCompanies,
  selectTargetCompanyId,
} from './tenant.selectors';

@Injectable({ providedIn: 'root' })
export class TenantFacade {
  private readonly store = inject(Store);

  readonly activeCompanyId = this.store.selectSignal(selectActiveCompanyId);
  readonly activeCompanyName = this.store.selectSignal(selectActiveCompanyName);
  readonly targetCompanyId = this.store.selectSignal(selectTargetCompanyId);
  readonly requiresCompanySelection = this.store.selectSignal(selectRequiresCompanySelection);
  readonly selectableCompanies = this.store.selectSignal(selectSelectableCompanies);

  selectCompany(companyId: string | null): void {
    this.store.dispatch(tenantActions.companySelected({ companyId }));
  }

  refreshSelectableCompanies(): void {
    this.store.dispatch(tenantActions.selectableCompaniesRequested());
  }
}
