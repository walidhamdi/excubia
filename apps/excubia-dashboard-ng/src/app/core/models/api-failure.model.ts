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
  /** 429 : secondes a attendre avant de reessayer (verrouillage du login, limitation). */
  readonly retryAfterSec?: number;
  /** 400 de validation : un message par champ refuse, pour les formulaires. */
  readonly details?: readonly string[];
}
