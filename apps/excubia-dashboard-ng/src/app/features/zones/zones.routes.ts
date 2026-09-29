import type { Routes } from '@angular/router';

export const zonesRoutes: Routes = [
  { path: '', loadComponent: () => import('./pages/zones-page/zones-page').then((m) => m.ZonesPage) },
];
