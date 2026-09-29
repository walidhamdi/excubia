import type { EnvironmentProviders } from '@angular/core';
import type { Action } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';

const SECRET_KEY = /password|token|secret/i;

/** Remplace toute valeur dont la cle ressemble a un secret, a toute profondeur. */
export const redactSecrets = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(redactSecrets) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, SECRET_KEY.test(key) ? '[masqué]' : redactSecrets(inner)]),
  ) as T;
};

/**
 * Devtools NgRx — build de DEVELOPPEMENT uniquement.
 *
 * En production ce fichier est remplace par `devtools.production.ts` (voir
 * `fileReplacements` dans angular.json) : la bibliotheque n'est meme pas dans
 * le bundle. Elle l'etait auparavant, en `logOnly`, et l'action de login y
 * exposait le mot de passe en clair a quiconque ouvrait l'extension Redux.
 *
 * Meme en dev, les secrets sont masques : aucune action ne devrait en porter,
 * c'est un filet de securite, pas la regle.
 */
export const devtoolsProviders = (): EnvironmentProviders[] => [
  provideStoreDevtools({
    maxAge: 50,
    connectInZone: false,
    actionSanitizer: (action: Action) => redactSecrets(action),
    stateSanitizer: (state: object) => redactSecrets(state),
  }),
];
