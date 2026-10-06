import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { Role } from '@prisma/client';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import {
  resolveCompanyFilter,
  resolveTargetCompany,
} from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import { BCRYPT_COST, assertPasswordPolicy } from '../auth/password.policy';
import { TokenService } from '../auth/token.service';
import { findCompanySystemRole } from '../rbac/company-roles';
import { PrincipalService } from '../auth/principal.service';

/** Never exposed by the API, and never settable through it. */
const PUBLIC_FIELDS = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  zone: true,
  skills: true,
  isActive: true,
  createdAt: true,
  companyId: true,
  roleId: true,
  roleRef: { select: { id: true, name: true } },
} as const;

/** Roles a CLIENT_ADMIN may hand out inside its own company. */
const CLIENT_ADMIN_GRANTABLE: Role[] = ['TECHNICIAN', 'CONTROLLER', 'SUPERVISOR'];

@Injectable()
export class UsersService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private tokens: TokenService,
    private principals: PrincipalService,
  ) {}

  /**
   * Decides whether `actor` may create or move a user into `role`.
   *
   * - SUPER_ADMIN is never grantable over HTTP: the platform owner exists only
   *   through the seed, so no API path can mint another one.
   * - CLIENT_ADMIN is SUPER_ADMIN's to grant, per the tenancy rules.
   */
  private assertMayGrant(actor: AuthUser, role: Role | undefined) {
    if (!role) return;
    if (role === 'SUPER_ADMIN') {
      throw new ForbiddenException('Un SUPER_ADMIN ne peut pas etre cree via l\'API');
    }
    if (role === 'CLIENT_ADMIN' && actor.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Seul un SUPER_ADMIN peut creer un CLIENT_ADMIN');
    }
    if (actor.role === 'CLIENT_ADMIN' && !CLIENT_ADMIN_GRANTABLE.includes(role)) {
      throw new ForbiddenException(`Role ${role} non attribuable`);
    }
  }

  findAll(actor: AuthUser, companyId?: string) {
    return this.prisma.user.findMany({
      // Only bites for SUPER_ADMIN, whose reads are unscoped: it is the
      // dashboard's company selector.
      where: resolveCompanyFilter(actor, companyId),
      orderBy: { name: 'asc' },
      select: PUBLIC_FIELDS,
    });
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: PUBLIC_FIELDS });
    if (!user) throw new NotFoundException('Utilisateur introuvable');
    return user;
  }

  async create(
    data: {
      name: string; email: string; phone?: string; password: string;
      role?: Role; zone?: string; skills?: string[];
      /** SUPER_ADMIN only — it has no company of its own to fall back on. */
      companyId?: string;
    },
    actor: AuthUser,
  ) {
    if (!data?.email || !data?.password) {
      throw new BadRequestException('Email et mot de passe requis');
    }
    // AUTORISATION D'ABORD, validation ensuite.
    //
    // L'ordre inverse repondait « mot de passe trop court » a quelqu'un qui
    // n'avait de toute facon pas le droit de creer ce compte — ce qui lui
    // apprend que sa requete etait par ailleurs recevable. On ne valide pas la
    // charge utile d'une requete qu'on va refuser.
    this.assertMayGrant(actor, data.role);

    // Politique appliquee a la CREATION et au CHANGEMENT, jamais a la
    // connexion : un compte plus ancien que la politique doit pouvoir se
    // connecter, sinon la durcir enferme dehors ceux qu'elle protege.
    assertPasswordPolicy(data.password);

    // The tenant comes from the caller, not the payload: a CLIENT_ADMIN naming
    // another company gets a 403 rather than a silently relocated user.
    const companyId = resolveTargetCompany(actor, data.companyId);

    // Only SUPER_ADMIN reaches here with a company it did not already prove it
    // belongs to, so that is the one case where existence must be checked —
    // otherwise the FK would surface as an opaque 500.
    if (actor.role === 'SUPER_ADMIN') {
      const exists = await this.prisma.company.count({ where: { id: companyId } });
      if (exists === 0) throw new BadRequestException(`Societe ${companyId} introuvable`);
    }

    // Un compte SANS role n'a AUCUNE permission (voir JwtAuthGuard) : il se
    // connecterait et se verrait tout refuser. On resout donc le role demande,
    // ou le role systeme correspondant a l'enum, avant de creer.
    const roleId = await this.resolveRoleId(data.role ?? 'TECHNICIAN', companyId, actor);

    const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);
    return this.prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        password: passwordHash,
        role: data.role ?? 'TECHNICIAN',
        zone: data.zone,
        skills: data.skills ?? [],
        companyId,
        roleId,
      },
      select: PUBLIC_FIELDS,
    });
  }

  /**
   * Role systeme correspondant a l'enum demande.
   *
   * L'anti-escalade s'applique : on ne cree pas un compte plus puissant que
   * soi. `assertMayGrant` couvre deja le cas des roles systeme par leur nom ;
   * ce controle-ci verifie les PERMISSIONS effectives, qui sont ce qui compte.
   */
  private async resolveRoleId(role: Role, companyId: string, actor: AuthUser): Promise<string | undefined> {
    // Le role de base de LA societe du compte : chaque societe a sa copie.
    const target = await findCompanySystemRole(this.prisma, companyId, role.toLowerCase());
    if (!target) return undefined;
    const me = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { roleRef: { select: { permissions: true } } },
    });
    const mine = new Set(me?.roleRef?.permissions ?? []);
    const missing = target.permissions.filter((p) => !mine.has(p));
    if (missing.length) {
      throw new ForbiddenException(
        `Vous ne pouvez pas creer un compte plus puissant que le votre (manque : ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''})`,
      );
    }
    return target.id;
  }

  async update(id: string, data: any, actor: AuthUser) {
    // 404 (not 403) for another company's id: the scoped read finds nothing,
    // so the row is indistinguishable from one that does not exist.
    const current = await this.findOne(id);
    this.assertMayGrant(actor, data?.role);

    // companyId is stripped: moving a user between tenants is not an edit, and
    // allowing it here would let a CLIENT_ADMIN push an account into another
    // company (or pull one out of it).
    const { companyId: _ignored, roleId: _roleId, ...next } = { ...data };
    // L'enum change : le role RBAC suit (celui de la societe du compte), sinon
    // l'enum et les permissions decriraient deux roles differents.
    if (data?.role && data.role !== current.role && current.companyId) {
      const roleId = await this.resolveRoleId(data.role, current.companyId, actor);
      if (roleId) next.roleId = roleId;
    }
    if (typeof next.password === 'string' && next.password.length > 0) {
      assertPasswordPolicy(next.password);
      next.password = await bcrypt.hash(next.password, BCRYPT_COST);
      // Un administrateur qui reinitialise un mot de passe ferme les sessions
      // du compte concerne. Sans cela, reprendre la main sur un compte
      // compromis laisserait l'intrus connecte jusqu'a expiration de son
      // refresh token — sept jours.
      await this.tokens.revokeAllForUser(id, 'password-reset-by-admin');
    } else {
      delete next.password;
    }
    const updated = await this.prisma.user.update({ where: { id }, data: next, select: PUBLIC_FIELDS });
    // Role ou activation peuvent avoir change : la requete suivante du compte
    // doit le voir, pas une copie en cache.
    await this.principals.invalidateUser(id);
    return updated;
  }

  async delete(id: string, actor: AuthUser) {
    if (id === actor.id) throw new BadRequestException('Impossible de supprimer son propre compte');
    await this.findOne(id);
    const deleted = await this.prisma.user.delete({ where: { id }, select: PUBLIC_FIELDS });
    await this.principals.invalidateUser(id);
    return deleted;
  }
}
