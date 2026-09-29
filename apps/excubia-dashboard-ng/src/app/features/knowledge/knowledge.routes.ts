import type { Routes } from '@angular/router';

/** A LIVRER — remplacer par les routes de la feature. */
export const knowledgeRoutes: Routes = [
  {
    path: '',
    data: { title: 'Base de connaissances' },
    loadComponent: () => import('@shared/ui/under-construction').then((m) => m.UnderConstruction),
  },
];
