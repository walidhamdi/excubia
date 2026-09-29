import type { Routes } from '@angular/router';

export const myActivityRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/my-activity-page/my-activity-page').then((m) => m.MyActivityPage),
  },
];
