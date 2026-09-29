import { HttpErrorResponse } from '@angular/common/http';
import type { ApiFailure } from '@core/models/api-failure.model';

interface NestErrorBody {
  readonly statusCode?: number;
  readonly message?: string | readonly string[];
  readonly error?: string;
  readonly retryAfter?: number;
}

const retryAfterOf = (error: HttpErrorResponse, body: NestErrorBody): number | undefined => {
  if (typeof body.retryAfter === 'number') return body.retryAfter;
  const header = Number(error.headers?.get('Retry-After'));
  return Number.isFinite(header) && header > 0 ? header : undefined;
};

/**
 * Traduit un echec de transport en echec applicatif.
 *
 * Les messages sont formules du point de vue de l'utilisateur, pas du
 * protocole : un 404 sur une ressource d'une autre societe n'est pas
 * "introuvable" par accident, c'est le comportement voulu de l'isolation
 * tenant, et le texte doit le rendre comprehensible.
 */
export const toApiFailure = (error: unknown): ApiFailure => {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: 0, message: 'Erreur inattendue' };
  }

  const body = (error.error ?? {}) as NestErrorBody;
  const serverMessage = Array.isArray(body.message)
    ? body.message.join(', ')
    : typeof body.message === 'string'
      ? body.message
      : undefined;

  const code = typeof body.error === 'string' ? body.error : undefined;

  switch (error.status) {
    case 0:
      return { status: 0, message: 'Serveur injoignable — vérifiez la connexion.' };
    case 400:
      return {
        status: 400,
        message: serverMessage ?? 'Requête refusée : vérifiez les champs saisis.',
        code,
        details: Array.isArray(body.message) ? body.message : serverMessage ? [serverMessage] : [],
      };
    case 401:
      return { status: 401, message: serverMessage ?? 'Session expirée — reconnectez-vous.' };
    case 403:
      return { status: 403, message: serverMessage ?? "Vous n'avez pas les droits pour cette action." };
    case 404:
      return { status: 404, message: serverMessage ?? 'Ressource introuvable dans votre société.' };
    case 409:
      return { status: 409, message: serverMessage ?? 'Conflit : cette valeur est déjà utilisée.' };
    case 429: {
      const retryAfterSec = retryAfterOf(error, body);
      return {
        status: 429,
        message: serverMessage ?? 'Trop de requêtes — patientez un instant.',
        retryAfterSec,
      };
    }
    default:
      // 5xx : jamais le detail technique du serveur, qui n'aide pas l'utilisateur.
      if (error.status >= 500) {
        return { status: error.status, message: 'Le serveur a rencontré une erreur. Réessayez dans un instant.', code };
      }
      return { status: error.status, message: serverMessage ?? `Erreur ${error.status}`, code };
  }
};
