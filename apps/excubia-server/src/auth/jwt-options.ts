import type { JwtSignOptions, JwtVerifyOptions } from '@nestjs/jwt';
import type { AppConfig } from '../config/configuration';

/**
 * Options de signature et de verification, partagees par TOUS les endroits qui
 * manipulent un JWT : la signature (TokenService), la verification HTTP
 * (JwtAuthGuard) et la verification du handshake temps reel (EventsGateway).
 *
 * Partagees et non recopiees, parce qu'une divergence entre elles ne se voit
 * pas : un jeton signe avec une audience et verifie sans elle passe. La regle
 * ne vaut que si les deux cotes lisent la meme constante.
 *
 * Ce qui est fixe ici, et pourquoi :
 *
 *   - `algorithms: ['HS256']` — la verification n'accepte QU'UN algorithme.
 *     Sans cette liste, `jsonwebtoken` accepte tout algorithme de la meme
 *     famille que la cle fournie, et c'est la porte de la confusion
 *     d'algorithme. `alg: none` est deja refuse des lors qu'une cle est
 *     donnee ; l'expliciter coute une ligne et supprime la question.
 *
 *   - `issuer` / `audience` — un jeton signe pour une autre application avec
 *     le meme secret (un environnement de recette qui partagerait le secret,
 *     par exemple) est rejete. C'est du cloisonnement, pas de la ceinture.
 *
 *   - `clockTolerance: 5` — cinq secondes, la derive typique entre deux
 *     machines synchronisees en NTP. Plus large, on prolonge la validite d'un
 *     jeton expire ; plus etroit, on refuse des jetons legitimes.
 */

export const JWT_ALGORITHM = 'HS256' as const;
export const JWT_CLOCK_TOLERANCE_SEC = 5;

export const accessSignOptions = (config: AppConfig['jwt']): JwtSignOptions => ({
  algorithm: JWT_ALGORITHM,
  // `jsonwebtoken` type `expiresIn` par un litteral (`"15m"` | `"1h"` | …)
  // que la valeur d'environnement, une `string` quelconque, ne satisfait pas.
  // La forme est deja verifiee au demarrage par `env.validation` — le cast
  // reconnait cette verification, il ne la contourne pas.
  expiresIn: config.accessExpiresIn as `${number}m`,
  issuer: config.issuer,
  audience: config.audience,
});

export const verifyOptions = (config: AppConfig['jwt']): JwtVerifyOptions => ({
  algorithms: [JWT_ALGORITHM],
  issuer: config.issuer,
  audience: config.audience,
  clockTolerance: JWT_CLOCK_TOLERANCE_SEC,
});
