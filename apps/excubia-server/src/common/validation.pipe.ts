import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { Body, Param, Query } from '@nestjs/common';
import type * as Joi from 'joi';

/**
 * Validation des entrees, adossee a Joi.
 *
 * POURQUOI PAS `ValidationPipe` DE NEST. Il ne fonctionne qu'avec
 * `class-validator` + `class-transformer`, soit DEUX dependances de plus — or
 * la consigne du lot n'en autorise que deux, `helmet` et `@nestjs/throttler`.
 *
 * Joi est deja installe et deja utilise pour valider l'environnement au
 * demarrage : la meme grammaire sert donc aux deux frontieres d'entree du
 * serveur. Les trois garanties attendues sont couvertes :
 *
 *   `whitelist`            -> `stripUnknown` (les champs inconnus disparaissent)
 *   `forbidNonWhitelisted` -> `unknown(false)`, le defaut Joi (ils sont REFUSES)
 *   `transform`            -> `convert: true` ("3" -> 3, "true" -> true)
 *
 * On retient `unknown(false)` : un champ inconnu est REFUSE, pas retire
 * silencieusement. C'est ce qui ferme l'affectation de masse — `PUT
 * /knowledge/:id { companyId: "<autre societe>" }` passait jusqu'ici jusqu'a
 * Prisma, qui deplacait la fiche chez un autre client. Refuser dit a
 * l'appelant honnete qu'il s'est trompe, et arrete l'autre.
 */
@Injectable()
export class JoiValidationPipe implements PipeTransform {
  constructor(private readonly schema: Joi.Schema) {}

  transform(value: unknown) {
    const { error, value: sanitised } = this.schema.validate(value ?? {}, {
      // Tous les problemes d'un coup : corriger un formulaire champ par champ,
      // une requete par erreur, est inutilement penible.
      abortEarly: false,
      convert: true,
    });

    if (error) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'VALIDATION_FAILED',
        message: error.details.map((d) => d.message),
      });
    }
    return sanitised;
  }
}

/**
 * `@ValidatedBody(schema)` — `@Body()` avec son schema.
 *
 * Le schema est declare AU POINT D'ENTREE, a cote de la signature qu'il
 * decrit. Un fichier de DTO separe se desynchronise du handler sans que rien
 * ne le signale ; ici les deux se lisent d'un seul regard, et le test de
 * couverture (`validation-coverage.spec.ts`) verifie qu'aucun `@Body()` nu ne
 * subsiste.
 */
export const ValidatedBody = (schema: Joi.Schema) => Body(new JoiValidationPipe(schema));

/** Idem pour la chaine de requete (`?companyId=…&limit=…`). */
export const ValidatedQuery = (schema: Joi.Schema) => Query(new JoiValidationPipe(schema));

/** Idem pour les parametres de route. */
export const ValidatedParam = (name: string, schema: Joi.Schema) =>
  Param(name, new JoiValidationPipe(schema));
