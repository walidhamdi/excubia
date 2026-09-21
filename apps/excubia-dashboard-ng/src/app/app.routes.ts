import type { Routes } from '@angular/router';
import { anonymousGuard, authGuard } from '@core/guards/auth.guard';
import { requireCapability } from '@core/guards/capability.guard';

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
      { path: '', pathMatch: 'full', redirectTo: 'machines' },
      {
        path: 'companies',
        canActivate: [requireCapability('company:read')],
        loadChildren: () => import('@features/companies/companies.routes').then((m) => m.companiesRoutes),
      },
      {
        path: 'zones',
        canActivate: [requireCapability('zone:read')],
        loadChildren: () => import('@features/zones/zones.routes').then((m) => m.zonesRoutes),
      },
      {
        path: 'machines',
        canActivate: [requireCapability('machine:read')],
        loadChildren: () => import('@features/machines/machines.routes').then((m) => m.machinesRoutes),
      },
      {
        path: 'staff',
        canActivate: [requireCapability('staff:read')],
        loadChildren: () => import('@features/staff/staff.routes').then((m) => m.staffRoutes),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
