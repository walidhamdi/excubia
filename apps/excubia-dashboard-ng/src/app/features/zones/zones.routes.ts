import type { Routes } from '@angular/router';
import { provideState } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { zonesFeature } from './store/zones.reducer';
import * as zonesEffects from './store/zones.effects';

export const zonesRoutes: Routes = [
  {
    path: '',
    providers: [provideState(zonesFeature), provideEffects(zonesEffects)],
    loadComponent: () => import('./pages/zones-page/zones-page').then((m) => m.ZonesPage),
  },
];
