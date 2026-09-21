import { HttpErrorResponse } from '@angular/common/http';
import type { ApiFailure } from '@core/models/api-failure.model';

interface NestErrorBody {
  readonly statusCode?: number;
  readonly message?: string | readonly string[];
  readonly error?: string;
}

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

  switch (error.status) {
    case 0:
      return { status: 0, message: 'Serveur injoignable' };
    case 401:
      return { status: 401, message: 'Session expiree — reconnectez-vous.' };
    case 403:
      return { status: 403, message: serverMessage ?? "Vous n'avez pas les droits pour cette action." };
    case 404:
      return { status: 404, message: serverMessage ?? 'Ressource introuvable dans votre societe.' };
    case 409:
      return { status: 409, message: serverMessage ?? 'Conflit : cette valeur est deja utilisee.' };
    default:
      return { status: error.status, message: serverMessage ?? `Erreur ${error.status}` };
  }
};
