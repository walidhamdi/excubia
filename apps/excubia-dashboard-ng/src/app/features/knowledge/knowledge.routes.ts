import type { Routes } from '@angular/router';

export const knowledgeRoutes: Routes = [
  { path: '', loadComponent: () => import('./pages/knowledge-page/knowledge-page').then((m) => m.KnowledgePage) },
  {
    path: ':id',
    title: 'Fiche — Excubia',
    loadComponent: () =>
      import('./pages/knowledge-detail-page/knowledge-detail-page').then((m) => m.KnowledgeDetailPage),
  },
];
