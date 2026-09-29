import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const analyticsRoutes: Routes = [
  {
    path: '',
    data: { title: 'Analytique' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
