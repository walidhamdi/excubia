import type { Routes } from '@angular/router';
import { provideState } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { companiesFeature } from './store/companies.reducer';
import * as companiesEffects from './store/companies.effects';

/**
 * Le slice et ses effects sont fournis PAR LA ROUTE : ils ne sont charges —
 * et n'occupent de la memoire — que si l'utilisateur ouvre reellement cette
 * section. Le reducer ne pese pas dans le bundle initial.
 */
export const companiesRoutes: Routes = [
  {
    path: '',
    providers: [provideState(companiesFeature), provideEffects(companiesEffects)],
    loadComponent: () => import('./pages/companies-page/companies-page').then((m) => m.CompaniesPage),
  },
];
