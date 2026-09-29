import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const validationsRoutes: Routes = [
  {
    path: '',
    data: { title: 'Validations' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
