import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const settingsRoutes: Routes = [
  {
    path: '',
    data: { title: 'Réglages' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
