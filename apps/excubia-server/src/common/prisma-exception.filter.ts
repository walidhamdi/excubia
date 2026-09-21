import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Maps Prisma's known request errors onto HTTP status codes.
 *
 * This matters for tenant isolation, not just for tidiness. TenantPrisma
 * narrows the `where` of an update/delete to the caller's company, so touching
 * another company's row raises P2025 ("record not found") — semantically a 404.
 * Without this filter that surfaced as a 500, which both leaks "something
 * happened here" and is the wrong contract: from the caller's point of view
 * the row genuinely does not exist.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const response = host.switchToHttp().getResponse<Response>();

    switch (exception.code) {
      case 'P2025': // record required but not found
        return response.status(HttpStatus.NOT_FOUND).json({
          statusCode: HttpStatus.NOT_FOUND,
          message: 'Ressource introuvable',
        });
      case 'P2002': // unique constraint violation
        return response.status(HttpStatus.CONFLICT).json({
          statusCode: HttpStatus.CONFLICT,
          message: `Valeur deja utilisee: ${(exception.meta?.target as string[])?.join(', ') ?? 'contrainte unique'}`,
        });
      case 'P2003': // foreign key constraint violation
        return response.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Reference invalide',
        });
      // P2021 (table absente) / P2022 (colonne absente) : le code attend un
      // schema que la base n'a pas. Ce n'est pas une panne applicative, c'est
      // une migration en retard — et un 500 « Internal server error » envoie
      // chercher le probleme au mauvais endroit. On le nomme, avec le detail
      // Prisma, pour que la reponse designe la cause.
      case 'P2021':
      case 'P2022':
        this.logger.error(`Schema desynchronise (${exception.code}): ${exception.message}`);
        // `exception.meta` nommait la table ou la colonne manquante. Utile a
        // l'exploitant, mais c'est une description du schema envoyee a un
        // client qui n'a pas a le connaitre — la ligne de journal juste
        // au-dessus la porte deja, pour qui a le droit de la lire.
        return response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          error: 'SCHEMA_OUT_OF_DATE',
          message:
            'Base de donnees non migree : le serveur attend un schema absent. ' +
            'Appliquez les migrations en attente (npx prisma migrate deploy).',
        });
      default:
        this.logger.error(`Prisma ${exception.code}: ${exception.message}`);
        return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Internal server error',
        });
    }
  }
}
