import type { Routes } from '@angular/router';

export const jetsonsRoutes: Routes = [
  { path: '', loadComponent: () => import('./pages/jetsons-page/jetsons-page').then((m) => m.JetsonsPage) },
  {
    path: ':id',
    title: 'Boîtier — Excubia',
    loadComponent: () => import('./pages/jetson-detail-page/jetson-detail-page').then((m) => m.JetsonDetailPage),
  },
];
