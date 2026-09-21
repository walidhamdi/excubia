import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Filtre attrape-tout : rien d'imprevu ne sort tel quel.
 *
 * Nest ne met deja pas de pile d'appels dans le corps HTTP. Ce filtre ferme
 * les fuites qui restent, plus discretes :
 *
 *   - le MESSAGE d'une exception non-HTTP. Une erreur de pilote base cite la
 *     requete, parfois l'hote et l'utilisateur ; une erreur de systeme de
 *     fichiers cite un chemin absolu. Le client recoit desormais un texte
 *     fixe, et la cause part dans les journaux serveur, avec sa pile — la ou
 *     elle sert a quelqu'un qui a deja le droit de la lire.
 *
 *   - les 500 muets. Chaque erreur inattendue est journalisee avec sa methode
 *     et son chemin, ce qui la rend cherchable.
 *
 * Les `HttpException` passent inchangees : elles ont ete redigees pour etre
 * lues par l'appelant, c'est tout leur objet.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    // Une exception WebSocket ou un contexte non HTTP n'a pas de reponse a
    // ecrire : on relance plutot que d'ecrire dans le vide.
    if (host.getType() !== 'http') throw exception;

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      // 5xx meme volontaire : la cause merite le journal.
      if (status >= 500) {
        this.logger.error(
          `${request.method} ${request.url} -> ${status}`,
          (exception as Error).stack,
        );
      }
      return response
        .status(status)
        .json(typeof body === 'string' ? { statusCode: status, message: body } : body);
    }

    this.logger.error(
      `${request.method} ${request.url} -> 500 ${(exception as Error)?.message ?? exception}`,
      (exception as Error)?.stack,
    );

    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Erreur interne du serveur',
    });
  }
}
