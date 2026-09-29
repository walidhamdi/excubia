import type { Routes } from '@angular/router';
import { requirePermission } from '@core/guards/permission.guard';
import { firstAllowedSettingsSection } from './settings-sections';

/**
 * Une route par section : chaque page (et son store) n'est chargee et
 * instanciee que lorsqu'on l'ouvre. Les guards reprennent les permissions des
 * onglets (`settings-sections.ts`).
 */
export const settingsRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/settings-page/settings-page').then((m) => m.SettingsPage),
    children: [
      { path: '', pathMatch: 'full', redirectTo: () => firstAllowedSettingsSection() },
      {
        path: 'escalation',
        title: 'Escalade — Réglages — Excubia',
        canActivate: [requirePermission('escalation:read')],
        loadComponent: () => import('./pages/escalation-page/escalation-page').then((m) => m.EscalationPage),
      },
      {
        path: 'planned-stops',
        title: 'Arrêts planifiés — Réglages — Excubia',
        canActivate: [requirePermission('plannedstop:read')],
        loadComponent: () =>
          import('./pages/planned-stops-page/planned-stops-page').then((m) => m.PlannedStopsPage),
      },
      {
        path: 'roles',
        title: 'Rôles & permissions — Réglages — Excubia',
        canActivate: [requirePermission('role:read')],
        loadComponent: () => import('./pages/roles-page/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'learning',
        title: 'Apprentissage — Réglages — Excubia',
        canActivate: [requirePermission('learning:manage')],
        loadComponent: () => import('./pages/learning-page/learning-page').then((m) => m.LearningPage),
      },
    ],
  },
];
