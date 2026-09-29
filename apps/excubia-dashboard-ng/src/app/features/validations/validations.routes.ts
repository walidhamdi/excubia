import type { Routes } from '@angular/router';

export const validationsRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/validations-page/validations-page').then((m) => m.ValidationsPage),
  },
];
