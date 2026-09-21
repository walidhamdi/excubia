import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import type { AuthenticatedRequest } from '../auth/auth-user';
import { PERMISSIONS } from './permissions.catalog';

export const PERMISSION_KEY = 'excubia:permission';
export const NO_PERMISSION_KEY = 'excubia:no-permission';

/**
 * La permission exigee par une route.
 *
 * UNE seule par route, pas une liste : « il faut A ou B » se lit deux fois et
 * s'interprete de deux facons. Si une action a besoin de deux droits, c'est
 * qu'elle en merite un a elle.
 */
export const RequirePermission = (permission: string) =>
  SetMetadata(PERMISSION_KEY, permission);

/**
 * Route deliberement sans permission, avec sa RAISON.
 *
 * L'exemption est explicite et enumerable (`grep NoPermissionRequired`) : le
 * defaut reste le refus. Sans ce decorateur, une route non annotee ferait
 * echouer le demarrage — voir `assertEveryRouteMapped`.
 */
export const NoPermissionRequired = (reason: string) =>
  SetMetadata(NO_PERMISSION_KEY, reason);

const KNOWN = new Set(PERMISSIONS.map((p) => p.key));

/**
 * Autorisation par permission — FAIL-CLOSED.
 *
 * Remplace `RolesGuard` : plus aucune route ne raisonne par nom de role. Un
 * nom de role est une categorie de personnes ; une permission est une action.
 * Le premier ne se compose pas (« et si un contremaitre pouvait aussi… » finit
 * en liste de roles a rallonge), la seconde si.
 *
 * Les permissions sont RELUES A CHAQUE REQUETE par `JwtAuthGuard`, jamais lues
 * dans le jeton : modifier un role prend effet a la requete suivante de ses
 * porteurs, sans reconnexion.
 *
 * Trois refus, tous silencieux cote appelant :
 *   - route sans mapping         -> 403 (et le serveur ne demarre meme pas)
 *   - permission hors catalogue  -> 403
 *   - permission absente du role -> 403, en NOMMANT la permission manquante
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    if (context.getType() !== 'http') return true;

    const exempt = this.reflector.getAllAndOverride<string | undefined>(NO_PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (exempt) return true;

    const required = this.reflector.getAllAndOverride<string | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) throw new UnauthorizedException('Token manquant');

    // Une route sans permission declaree est refusee. Le demarrage l'aurait
    // deja bloquee ; ceci couvre le cas ou l'assertion serait desactivee.
    if (!required) {
      throw new ForbiddenException(
        "Cette route n'a pas de permission associee et est donc refusee.",
      );
    }
    if (!KNOWN.has(required)) {
      throw new ForbiddenException(`Permission « ${required} » inconnue du catalogue.`);
    }

    if (!user.permissions?.includes(required)) {
      const def = PERMISSIONS.find((p) => p.key === required);
      throw new ForbiddenException(
        `Vous n'avez pas la permission « ${def?.label ?? required} » (${required}).`,
      );
    }
    return true;
  }
}
