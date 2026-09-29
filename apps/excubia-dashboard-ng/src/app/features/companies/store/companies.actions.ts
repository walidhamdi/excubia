import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { ApiFailure } from '@core/models/api-failure.model';
import type { Company, CompanyCreated, CreateCompanyCommand } from '@domain/companies/company.model';

export const companiesActions = createActionGroup({
  source: 'Companies',
  events: {
    'Page Opened': emptyProps(),
    'Load Succeeded': props<{ companies: readonly Company[] }>(),
    'Load Failed': props<{ failure: ApiFailure }>(),

    'Create Submitted': props<{ command: CreateCompanyCommand }>(),
    'Create Succeeded': props<{ created: CompanyCreated }>(),
    'Create Failed': props<{ failure: ApiFailure }>(),
    'Create Dialog Closed': emptyProps(),
  },
});
