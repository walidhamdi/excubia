import type { ApiFailure } from '@core/models/api-failure.model';

/**
 * Duree de verrouillage (secondes) d'un echec de connexion, ou `null`.
 *
 * `retryAfterSec` vient du corps du 429 (ou de l'en-tete Retry-After) ; a
 * defaut, on retombe sur le nombre du message serveur
 * (« Reessayez dans 42 seconde(s). »).
 */
export const lockoutSeconds = (failure: ApiFailure | null): number | null => {
  if (!failure || failure.status !== 429) return null;
  const explicit = failure.retryAfterSec;
  if (explicit !== undefined && Number.isFinite(explicit) && explicit > 0) return Math.ceil(explicit);
  const match = /(\d+)\s*seconde/i.exec(failure.message);
  // 429 sans duree lisible : une minute, plutot que de laisser marteler.
  return match ? Number(match[1]) : 60;
};

/** Message affiche a l'utilisateur pour un echec de connexion. */
export const loginFailureMessage = (failure: ApiFailure): string => {
  // Le mapper commun traduit tout 401 en « session expiree », faux ici : a la
  // connexion, un 401 signifie identifiants refuses (ou compte desactive).
  if (failure.status === 401) return 'Identifiants refusés : e-mail ou mot de passe incorrect, ou compte désactivé.';
  if (failure.status === 0) return 'Serveur injoignable. Vérifiez votre connexion puis réessayez.';
  return failure.message;
};

/** « 1 min 05 s » / « 42 s ». */
export const formatCountdown = (seconds: number): string => {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return minutes ? `${minutes} min ${String(rest).padStart(2, '0')} s` : `${rest} s`;
};
