import type { Routes } from '@angular/router';

/**
 * Le detail est une route ENFANT de la liste : il s'affiche en dialogue
 * au-dessus d'elle, la liste garde son etat (page, filtres, lignes depliees)
 * et une URL `/repair-orders/:id` reste partageable.
 */
export const repairOrdersRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/repair-orders-page/repair-orders-page').then((m) => m.RepairOrdersPage),
    children: [
      {
        path: ':id',
        title: 'Ordre de réparation — Excubia',
        loadComponent: () => import('./pages/repair-order-detail/repair-order-detail').then((m) => m.RepairOrderDetail),
      },
    ],
  },
];
