import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const repairOrdersRoutes: Routes = [
  {
    path: '',
    data: { title: 'Ordres de réparation' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
