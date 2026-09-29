import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const systemHealthRoutes: Routes = [
  {
    path: '',
    data: { title: 'Santé système' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
