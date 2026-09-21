import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC_KEY } from './public.decorator';
import { verifyOptions } from './jwt-options';
import type { AppConfig } from '../config/configuration';
import type { AuthenticatedRequest, JwtPayload } from './auth-user';

const BEARER_PREFIX = 'Bearer ';

/**
 * Global authentication guard — fail-closed.
 *
 * Registered as an APP_GUARD, so every route requires a valid token unless it
 * is marked @Public(). Before this guard existed the whole API was reachable
 * unauthenticated; the default had to flip from "open" to "closed", which is
 * why the opt-out is explicit and enumerable.
 *
 * The principal is RELOADED FROM THE DATABASE on every request rather than
 * trusted from the token body. A token stays valid for JWT_EXPIRES_IN (24h by
 * default), so without a reload a demoted, re-tenanted or deactivated user
 * would keep their old privileges for up to a day.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly verify: ReturnType<typeof verifyOptions>;

  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    // The RAW Prisma client, deliberately: the tenant context does not exist
    // yet at this point, and looking up the caller must never be scoped by it.
    private readonly prisma: PrismaService,
    config: ConfigService<AppConfig, true>,
  ) {
    // Options de verification PARTAGEES avec la signature et avec le handshake
    // temps reel : algorithme unique (HS256), emetteur et audience exiges,
    // tolerance d'horloge bornee. Recopiees, elles divergeraient sans que rien
    // ne le signale — un jeton signe avec une audience et verifie sans elle
    // passe.
    this.verify = verifyOptions(config.get('jwt', { infer: true }));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    // Global guards fire for every execution context. The socket.io gateway is
    // out of scope for this lot (it broadcasts, it does not serve per-tenant
    // reads), so non-HTTP contexts pass through untouched.
    if (context.getType() !== 'http') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers?.authorization;
    if (!header || !header.startsWith(BEARER_PREFIX)) {
      throw new UnauthorizedException('Token manquant');
    }

    const token = header.slice(BEARER_PREFIX.length).trim();
    let payload: JwtPayload;
    try {
      payload = this.jwt.verify<JwtPayload>(token, this.verify);
    } catch {
      throw new UnauthorizedException('Token invalide');
    }
    if (!payload?.id) throw new UnauthorizedException('Token invalide');

    // Le role est joint ICI : c'est ce qui rend l'effet immediat. Une
    // permission retiree a un role vaut des la requete suivante de ses
    // porteurs — aucune reconnexion, et aucun droit perime ne survit dans un
    // jeton signe pour 15 minutes.
    const loaded = await this.prisma.user.findUnique({
      where: { id: payload.id },
      select: {
        id: true,
        role: true,
        companyId: true,
        isActive: true,
        roleId: true,
        roleRef: { select: { id: true, name: true, permissions: true } },
      },
    });
    const user = loaded && {
      id: loaded.id,
      role: loaded.role,
      companyId: loaded.companyId,
      isActive: loaded.isActive,
      roleId: loaded.roleId,
      roleName: loaded.roleRef?.name ?? null,
      // Aucun role attribue = aucun droit. Un compte cree hors migration ne
      // doit pas se retrouver tout-puissant par defaut.
      permissions: loaded.roleRef?.permissions ?? [],
    };
    if (!user) throw new UnauthorizedException('Utilisateur inconnu');
    if (!user.isActive) throw new UnauthorizedException('Compte desactive');

    // Invariant: companyId is null if and only if the role is SUPER_ADMIN.
    // A tenant-bound account with no company would silently read nothing and
    // write orphan rows, so it is rejected outright instead.
    if (user.role === 'SUPER_ADMIN' && user.companyId !== null) {
      throw new UnauthorizedException(
        'SUPER_ADMIN ne peut pas etre rattache a une societe',
      );
    }
    if (user.role !== 'SUPER_ADMIN' && !user.companyId) {
      throw new UnauthorizedException('Compte sans societe rattachee');
    }

    request.user = user;
    return true;
  }
}
