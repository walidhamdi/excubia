import type { Routes } from '@angular/router';

/**
 * Aucun provider de route : chaque page fournit son propre store, cree a
 * l'ouverture et detruit a la sortie. Le parametre `:id` arrive dans l'input
 * `id` des pages (`withComponentInputBinding`).
 */
export const machinesRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/machines-page/machines-page').then((m) => m.MachinesPage),
  },
  {
    path: ':id',
    title: 'Fiche machine — Excubia',
    loadComponent: () =>
      import('./pages/machine-detail-page/machine-detail-page').then((m) => m.MachineDetailPage),
  },
  {
    path: ':id/config',
    title: 'Configuration machine — Excubia',
    loadComponent: () =>
      import('./pages/machine-config-page/machine-config-page').then((m) => m.MachineConfigPage),
  },
];
