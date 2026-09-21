import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { CompanyRef } from '@core/models/company-ref.model';

export const tenantActions = createActionGroup({
  source: 'Tenant',
  events: {
    'Company Selected': props<{ companyId: string | null }>(),
    'Selection Cleared': emptyProps(),

    'Selectable Companies Requested': emptyProps(),
    'Selectable Companies Loaded': props<{ companies: readonly CompanyRef[] }>(),
    'Selectable Companies Failed': emptyProps(),
  },
});
