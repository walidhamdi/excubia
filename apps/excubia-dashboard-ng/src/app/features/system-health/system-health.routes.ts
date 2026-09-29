import type { Routes } from '@angular/router';

export const systemHealthRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/system-health-page/system-health-page').then((m) => m.SystemHealthPage),
  },
];
