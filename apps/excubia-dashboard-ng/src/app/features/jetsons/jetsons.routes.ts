import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const jetsonsRoutes: Routes = [
  {
    path: '',
    data: { title: 'Boîtiers' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
