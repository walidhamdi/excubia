import type { Routes } from '@angular/router';
import { anonymousGuard, authGuard } from '@core/guards/auth.guard';
import { firstAllowedSection, requirePermission } from '@core/guards/permission.guard';

/**
 * Chaque feature est chargee paresseusement : le bundle initial ne contient
 * que le shell et l'authentification. Les permissions des guards sont les
 * memes que celles du menu (`core/layout/navigation.ts`).
 */
export const routes: Routes = [
  {
    path: 'login',
    canActivate: [anonymousGuard],
    title: 'Connexion — Excubia',
    loadComponent: () =>
      import('@features/authentication/pages/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('@core/layout/shell/shell').then((m) => m.Shell),
    children: [
      // Pas de page d'accueil figee : un role sans `machine:read` bouclerait.
      { path: '', pathMatch: 'full', redirectTo: () => firstAllowedSection() },
      {
        path: 'no-access',
        loadComponent: () => import('@core/layout/no-access/no-access').then((m) => m.NoAccess),
      },
      {
        path: 'dashboard',
        title: 'Tableau de bord — Excubia',
        canActivate: [requirePermission('machine:read')],
        loadChildren: () => import('@features/dashboard/dashboard.routes').then((m) => m.dashboardRoutes),
      },
      {
        path: 'repair-orders',
        title: 'Ordres de réparation — Excubia',
        canActivate: [requirePermission('ticket:read')],
        loadChildren: () => import('@features/repair-orders/repair-orders.routes').then((m) => m.repairOrdersRoutes),
      },
      // Ancienne URL du tableau de bord React.
      { path: 'tickets', redirectTo: 'repair-orders' },
      {
        path: 'my-activity',
        title: 'Mon activité — Excubia',
        canActivate: [requirePermission('ticket:read')],
        loadChildren: () => import('@features/my-activity/my-activity.routes').then((m) => m.myActivityRoutes),
      },
      {
        path: 'validations',
        title: 'Validations — Excubia',
        canActivate: [requirePermission('validation:read', 'validation:read-all')],
        loadChildren: () => import('@features/validations/validations.routes').then((m) => m.validationsRoutes),
      },
      {
        path: 'analytics',
        title: 'Analytique — Excubia',
        canActivate: [requirePermission('analytics:read')],
        loadChildren: () => import('@features/analytics/analytics.routes').then((m) => m.analyticsRoutes),
      },
      {
        path: 'machines',
        title: 'Machines — Excubia',
        canActivate: [requirePermission('machine:read')],
        loadChildren: () => import('@features/machines/machines.routes').then((m) => m.machinesRoutes),
      },
      {
        path: 'jetsons',
        title: 'Boîtiers — Excubia',
        canActivate: [requirePermission('jetson:read')],
        loadChildren: () => import('@features/jetsons/jetsons.routes').then((m) => m.jetsonsRoutes),
      },
      {
        path: 'knowledge',
        title: 'Base de connaissances — Excubia',
        canActivate: [requirePermission('knowledge:read')],
        loadChildren: () => import('@features/knowledge/knowledge.routes').then((m) => m.knowledgeRoutes),
      },
      {
        path: 'zones',
        title: 'Zones — Excubia',
        canActivate: [requirePermission('zone:read')],
        loadChildren: () => import('@features/zones/zones.routes').then((m) => m.zonesRoutes),
      },
      {
        path: 'staff',
        title: 'Personnel — Excubia',
        canActivate: [requirePermission('user:read')],
        loadChildren: () => import('@features/staff/staff.routes').then((m) => m.staffRoutes),
      },
      {
        path: 'companies',
        title: 'Sociétés — Excubia',
        canActivate: [requirePermission('company:read')],
        loadChildren: () => import('@features/companies/companies.routes').then((m) => m.companiesRoutes),
      },
      {
        path: 'settings',
        title: 'Réglages — Excubia',
        canActivate: [requirePermission('escalation:read', 'plannedstop:read', 'learning:manage', 'role:read')],
        loadChildren: () => import('@features/settings/settings.routes').then((m) => m.settingsRoutes),
      },
      {
        path: 'system-health',
        title: 'Santé système — Excubia',
        canActivate: [requirePermission('systemhealth:read')],
        loadChildren: () => import('@features/system-health/system-health.routes').then((m) => m.systemHealthRoutes),
      },
      // Anciennes URL d'administration du dashboard React.
      { path: 'admin/machines', redirectTo: 'machines' },
      { path: 'admin/zones', redirectTo: 'zones' },
      { path: 'admin/users', redirectTo: 'staff' },
      { path: 'admin/companies', redirectTo: 'companies' },
      { path: 'admin/jetsons', redirectTo: 'jetsons' },
      { path: 'admin/knowledge', redirectTo: 'knowledge' },
      { path: 'admin/settings', redirectTo: 'settings' },
      { path: 'admin/escalation', redirectTo: 'settings' },
    ],
  },
  { path: '**', redirectTo: '' },
];
