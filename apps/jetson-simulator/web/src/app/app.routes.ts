import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./fleet/fleet-page').then(m => m.FleetPage) },
  { path: '**', redirectTo: '' },
];
