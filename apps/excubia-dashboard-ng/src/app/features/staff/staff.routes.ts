import type { Routes } from '@angular/router';
import { provideState } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { staffFeature } from './store/staff.reducer';
import * as staffEffects from './store/staff.effects';

export const staffRoutes: Routes = [
  {
    path: '',
    providers: [provideState(staffFeature), provideEffects(staffEffects)],
    loadComponent: () => import('./pages/staff-page/staff-page').then((m) => m.StaffPage),
  },
];
