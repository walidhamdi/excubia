import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import {
  ApplicationConfig,
  LOCALE_ID,
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withPreloading,
} from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { MessageService } from 'primeng/api';
import Aura from '@primeuix/themes/aura';
import { provideStore } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';

import { routes } from './app.routes';
import { PermissionPreloading } from '@core/routing/permission-preloading';
import { metaReducers, rootReducers } from '@core/state/app.state';
import * as authEffects from '@core/state/auth/auth.effects';
import * as tenantEffects from '@core/state/tenant/tenant.effects';
import { devtoolsProviders } from '@core/state/devtools';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { apiUrlInterceptor } from '@core/http/api-url.interceptor';
import { authInterceptor } from '@core/http/auth.interceptor';
import { tenantInterceptor } from '@core/http/tenant.interceptor';
import { errorInterceptor } from '@core/http/error.interceptor';
import { GlobalErrorHandler } from '@core/errors/global-error.handler';

// Dates, nombres et devises au format francais dans tous les pipes Angular.
registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'fr-FR' },
    provideBrowserGlobalErrorListeners(),

    provideRouter(
      routes,
      // Lie les params de route aux @Input() : les composants de page n'ont
      // plus a injecter ActivatedRoute ni a s'y abonner.
      withComponentInputBinding(),
      // Prechargement des seules sections autorisees, navigateur oisif : la
      // navigation reste instantanee sans telecharger le code des autres roles.
      withPreloading(PermissionPreloading),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),

    // ORDRE SIGNIFICATIF : l'URL est resolue, puis authentifiee, puis scopee
    // par societe, et l'intercepteur d'erreur enveloppe l'ensemble pour voir
    // les echecs de tous les precedents.
    provideHttpClient(
      withInterceptors([apiUrlInterceptor, authInterceptor, tenantInterceptor, errorInterceptor]),
    ),

    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: Aura,
        options: {
          darkModeSelector: '.app-dark',
          // Les styles PrimeNG sont injectes AVANT la couche applicative, pour
          // qu'une regle du design system l'emporte sans `!important`.
          cssLayer: { name: 'primeng', order: 'theme, base, primeng, app' },
        },
      },
    }),
    MessageService,

    provideStore(rootReducers, {
      metaReducers,
      runtimeChecks: {
        // Ces controles transforment une mutation accidentelle en erreur
        // immediate plutot qu'en bug d'affichage introuvable trois ecrans
        // plus loin. Actifs en dev uniquement : cout nul en production.
        strictStateImmutability: true,
        strictActionImmutability: true,
        strictStateSerializability: true,
        strictActionSerializability: true,
        strictActionWithinNgZone: false,
        strictActionTypeUniqueness: true,
      },
    }),
    // Tenant compris : sans ses effects, la liste des societes d'un
    // SUPER_ADMIN n'etait jamais chargee et le selecteur restait vide.
    provideEffects(authEffects, tenantEffects),
    ...devtoolsProviders(),

    { provide: ErrorHandler, useClass: GlobalErrorHandler },

    // Une session peut deja exister (jeton en stockage). On demande sa
    // restauration avant le premier rendu, sinon les guards trancheraient sur
    // un etat encore inconnu.
    provideAppInitializer(() => {
      inject(AuthFacade).restoreSession();
    }),
  ],
};
