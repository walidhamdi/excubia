/**
 * Echec applicatif normalise.
 *
 * `HttpErrorResponse` ne franchit jamais la couche API : les effects et les
 * reducers manipulent ce type, ce qui les rend testables sans simuler Angular
 * et garantit qu'aucun detail de transport ne fuit vers l'UI.
 */
export interface ApiFailure {
  readonly status: number;
  readonly message: string;
  /** Renseigne quand le serveur a repondu avec un code metier exploitable. */
  readonly code?: string;
}
