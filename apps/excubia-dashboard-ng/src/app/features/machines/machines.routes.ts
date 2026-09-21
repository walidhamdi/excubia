import type { Routes } from '@angular/router';
import { provideState } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { machinesFeature } from './store/machines.reducer';
import * as machinesEffects from './store/machines.effects';

export const machinesRoutes: Routes = [
  {
    path: '',
    providers: [provideState(machinesFeature), provideEffects(machinesEffects)],
    loadComponent: () => import('./pages/machines-page/machines-page').then((m) => m.MachinesPage),
  },
];
