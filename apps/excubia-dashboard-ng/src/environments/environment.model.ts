/**
 * Contrat d'environnement.
 *
 * Declare a part des valeurs pour que `environment.ts` et
 * `environment.production.ts` ne puissent pas diverger sans erreur de
 * compilation — un oubli de cle en production est sinon invisible jusqu'au
 * runtime.
 */
export interface Environment {
  readonly production: boolean;
  readonly apiUrl: string;
  readonly socketUrl: string;
}
