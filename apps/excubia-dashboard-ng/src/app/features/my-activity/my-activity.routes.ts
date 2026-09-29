import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const myActivityRoutes: Routes = [
  {
    path: '',
    data: { title: 'Mon activité' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
