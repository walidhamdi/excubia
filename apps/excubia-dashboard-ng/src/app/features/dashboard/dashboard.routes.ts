import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const dashboardRoutes: Routes = [
  {
    path: '',
    data: { title: 'Tableau de bord' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
