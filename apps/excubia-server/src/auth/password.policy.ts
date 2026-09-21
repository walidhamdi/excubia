import { BadRequestException } from '@nestjs/common';

/**
 * Politique de mots de passe, en un seul endroit.
 *
 * Elle etait dupliquee : `auth.service` et `users.service` declaraient chacun
 * leur `BCRYPT_COST = 10`, sans rien qui les tienne synchronises. Deux
 * constantes qui doivent etre egales et que rien n'oblige a l'etre finissent
 * par diverger.
 */

/**
 * Cout bcrypt. 10 -> 12 : chaque increment DOUBLE le travail, donc 12 coute
 * quatre fois plus qu'avant — cote serveur ~250 ms par verification, cote
 * attaquant autant par essai.
 *
 * Le salage est INTEGRE a bcrypt : `hash()` tire un sel aleatoire et l'inscrit
 * dans la chaine produite. Il n'y a donc aucun sel a gerer, et en ajouter un
 * manuellement n'apporterait rien.
 *
 * Les comptes existants ne sont pas casses : leur hache reste valide, et le
 * cout est releve tout seul a leur prochaine connexion reussie (voir
 * `needsRehash`), moment ou le clair est disponible.
 */
export const BCRYPT_COST = 12;

/**
 * 12 caracteres.
 *
 * La longueur prime sur la « complexite » : imposer majuscule + chiffre +
 * symbole produit surtout des `Password1!`, tres devinable. Douze caracteres
 * libres offrent nettement plus d'entropie reelle, et se retiennent.
 */
export const MIN_PASSWORD_LENGTH = 12;

const BCRYPT_PREFIX_PATTERN = /^\$2[aby]\$(\d{2})\$/;

export const isBcryptHash = (value: unknown): value is string =>
  typeof value === 'string' && BCRYPT_PREFIX_PATTERN.test(value);

/** Le cout est inscrit dans le hache : `$2b$10$...` a ete produit au cout 10. */
export const bcryptCostOf = (hash: string): number | null => {
  const match = BCRYPT_PREFIX_PATTERN.exec(hash);
  return match ? Number(match[1]) : null;
};

/** Vrai si le hache a ete produit sous le cout courant. */
export const needsRehash = (hash: string): boolean => {
  const cost = bcryptCostOf(hash);
  return cost !== null && cost < BCRYPT_COST;
};

/**
 * Applique la politique, ou refuse en 400 avec la raison.
 *
 * S'applique a la CREATION et au CHANGEMENT. Elle n'est deliberement PAS
 * appliquee a la connexion : un compte plus ancien que la politique doit
 * pouvoir se connecter — sinon la durcir enferme dehors ceux qu'elle protege.
 */
export const assertPasswordPolicy = (password: unknown): string => {
  if (typeof password !== 'string' || password.length === 0) {
    throw new BadRequestException('Mot de passe requis');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestException(
      `Mot de passe trop court : ${MIN_PASSWORD_LENGTH} caracteres minimum ` +
        `(${password.length} fourni${password.length > 1 ? 's' : ''}).`,
    );
  }
  // Un mot de passe fait uniquement d'un caractere repete a la longueur d'un
  // mot de passe fort et l'entropie d'un seul signe.
  if (new Set(password).size < 4) {
    throw new BadRequestException(
      'Mot de passe trop repetitif : au moins 4 caracteres differents.',
    );
  }
  return password;
};
