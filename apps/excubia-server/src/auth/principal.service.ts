import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService } from '../cache/cache.service';
import type { AppConfig } from '../config/configuration';
import type { AuthUser } from './auth-user';

/** Le compte, sans ses permissions : elles appartiennent au role. */
interface CachedUser {
  id: string;
  role: AuthUser['role'];
  companyId: string | null;
  isActive: boolean;
  roleId: string | null;
}

interface CachedRole {
  id: string;
  name: string;
  permissions: string[];
}

const userKey = (id: string) => `auth:user:${id}`;
const roleKey = (id: string) => `auth:role:${id}`;
const companyKey = (id: string) => `auth:company:${id}`;

/**
 * Charge le principal d'une requete, via un cache INVALIDE A L'ECRITURE.
 *
 * Avant ce service, `JwtAuthGuard` relisait compte et role en base a chaque
 * requete, pour qu'un droit retire vaille des la requete suivante. Le cache
 * garde cette promesse : toute ecriture passant par l'API sur un compte ou un
 * role appelle `invalidateUser` / `invalidateRole`, APRES l'ecriture en base.
 * Le TTL n'est que le filet des ecritures faites hors API (SQL direct, tests),
 * et d'une course etroite : une lecture en base commencee AVANT l'ecriture et
 * stockee APRES l'invalidation remet l'ancienne valeur, pour au plus un TTL.
 *
 * Deux cles et non une : un role modifie touche tous ses porteurs, et les
 * retrouver pour les invalider un par un couterait une requete. Separer le
 * role du compte rend l'invalidation d'un role en une seule suppression.
 */
@Injectable()
export class PrincipalService {
  private readonly ttlSec: number;

  constructor(
    // Client BRUT, deliberement : le contexte de tenant n'existe pas encore,
    // et chercher l'appelant ne doit jamais etre filtre par lui.
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.ttlSec = config.get('auth', { infer: true }).principalCacheTtlSec;
  }

  /** `null` si le compte n'existe pas. Les invariants restent aux appelants. */
  async load(userId: string): Promise<AuthUser | null> {
    const user = await this.cache.get<CachedUser>(userKey(userId));
    if (user) {
      if (!user.roleId) return compose(user, null);
      const role = await this.cache.get<CachedRole>(roleKey(user.roleId));
      if (role) return compose(user, role);
    }
    return this.loadFromDb(userId);
  }

  async invalidateUser(...userIds: string[]): Promise<void> {
    await this.cache.del(...userIds.map(userKey));
  }

  async invalidateRole(...roleIds: string[]): Promise<void> {
    await this.cache.del(...roleIds.map(roleKey));
  }

  /**
   * La societe est-elle active ? `false` aussi si elle n'existe plus.
   *
   * `Company.isActive` n'etait verifie NULLE PART a l'authentification :
   * desactiver une societe ne coupait l'acces d'aucun de ses comptes. Cle a
   * part, invalidee par `CompaniesService.update` : une desactivation vaut des
   * la requete suivante, pour tous ses comptes, en une seule suppression.
   */
  async isCompanyActive(companyId: string): Promise<boolean> {
    const hit = await this.cache.get<{ isActive: boolean }>(
      companyKey(companyId),
    );
    if (hit) return hit.isActive;
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { isActive: true },
    });
    const isActive = company?.isActive ?? false;
    if (company)
      await this.cache.set(companyKey(companyId), { isActive }, this.ttlSec);
    return isActive;
  }

  async invalidateCompany(companyId: string): Promise<void> {
    await this.cache.del(companyKey(companyId));
  }

  private async loadFromDb(userId: string): Promise<AuthUser | null> {
    // Une seule requete, role joint : c'est la lecture d'avant le cache.
    const loaded = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        companyId: true,
        isActive: true,
        roleId: true,
        roleRef: { select: { id: true, name: true, permissions: true } },
      },
    });
    // Un compte inconnu n'est pas mis en cache : un jeton d'un compte supprime
    // n'a pas a occuper une cle, et un compte recree doit etre vu aussitot.
    if (!loaded) return null;

    const { roleRef, ...user } = loaded;
    await this.cache.set(userKey(user.id), user, this.ttlSec);
    if (roleRef)
      await this.cache.set(roleKey(roleRef.id), roleRef, this.ttlSec);
    return compose(user, roleRef);
  }
}

function compose(user: CachedUser, role: CachedRole | null): AuthUser {
  return {
    id: user.id,
    role: user.role,
    companyId: user.companyId,
    isActive: user.isActive,
    roleId: user.roleId,
    roleName: role?.name ?? null,
    // Aucun role attribue = aucun droit. Un compte cree hors migration ne
    // doit pas se retrouver tout-puissant par defaut.
    permissions: role?.permissions ?? [],
  };
}
