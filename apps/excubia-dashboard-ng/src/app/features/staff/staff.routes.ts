import type { Routes } from '@angular/router';

export const staffRoutes: Routes = [
  { path: '', loadComponent: () => import('./pages/staff-page/staff-page').then((m) => m.StaffPage) },
];
