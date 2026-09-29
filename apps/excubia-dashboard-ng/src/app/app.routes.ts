import type { Routes } from '@angular/router';
import { anonymousGuard, authGuard } from '@core/guards/auth.guard';
import { firstAllowedSection, requirePermission } from '@core/guards/permission.guard';

/**
 * Chaque feature est chargee paresseusement : le bundle initial ne contient
 * que le shell et l'authentification. Une feature ajoutee demain n'alourdit
 * pas le premier chargement.
 */
export const routes: Routes = [
  {
    path: 'login',
    canActivate: [anonymousGuard],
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
        path: 'companies',
        canActivate: [requirePermission('company:read')],
        loadChildren: () => import('@features/companies/companies.routes').then((m) => m.companiesRoutes),
      },
      {
        path: 'zones',
        canActivate: [requirePermission('zone:read')],
        loadChildren: () => import('@features/zones/zones.routes').then((m) => m.zonesRoutes),
      },
      {
        path: 'machines',
        canActivate: [requirePermission('machine:read')],
        loadChildren: () => import('@features/machines/machines.routes').then((m) => m.machinesRoutes),
      },
      {
        path: 'staff',
        canActivate: [requirePermission('user:read')],
        loadChildren: () => import('@features/staff/staff.routes').then((m) => m.staffRoutes),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
