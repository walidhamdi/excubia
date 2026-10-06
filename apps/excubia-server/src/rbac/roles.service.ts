import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PrincipalService } from '../auth/principal.service';
import { resolveTargetCompany } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';
import {
  CONTESTED_PERMISSIONS,
  PERMISSIONS,
  RESOURCE_LABELS,
  SUPER_ADMIN_SLUG,
  SYSTEM_ROLES,
  assertCatalogueConsistent,
  isKnownPermission,
  isPlatformPermission,
  legacyEnumFor,
  type DataScope,
} from './permissions.catalog';
import { COMPANY_SYSTEM_ROLES, ensureCompanySystemRoles } from './company-roles';

export interface RoleInput {
  name?: string;
  description?: string | null;
  permissions?: string[];
  scopeKind?: DataScope;
  /** SUPER_ADMIN seulement — pour quelle societe le role est cree. */
  companyId?: string;
}

@Injectable()
export class RolesService implements OnModuleInit {
  private readonly logger = new Logger(RolesService.name);

  // Client BRUT : les roles systeme n'appartiennent a aucune societe, et la
  // resynchronisation au demarrage se fait hors de tout contexte de requete.
  constructor(
    private readonly prisma: PrismaService,
    // Chaque ecriture sur un role ou une attribution invalide le principal en
    // cache APRES l'ecriture : c'est ce qui garde vrai « effet a la requete
    // suivante ».
    private readonly principals: PrincipalService,
  ) {}

  /**
   * Resynchronise les roles systeme depuis le CODE a chaque demarrage.
   *
   * Ils appartiennent au code, pas a la base : une permission ajoutee au
   * catalogue arrive ainsi chez SUPER_ADMIN sans intervention, et une
   * modification faite a la main en base est ecrasee au redemarrage suivant.
   *
   * Super Admin est global (ses porteurs n'ont pas de societe). Les autres
   * roles de base existent EN UN EXEMPLAIRE PAR SOCIETE : chaque societe peut
   * personnaliser les siens (`customized`) sans toucher aux autres.
   */
  async onModuleInit() {
    assertCatalogueConsistent();
    try {
      const def = SYSTEM_ROLES.find((r) => r.slug === SUPER_ADMIN_SLUG)!;
      const data = {
        name: def.name,
        description: def.description,
        isSystem: true,
        scopeKind: def.scopeKind,
        permissions: [...def.permissions],
        customized: false,
      };
      // Pas d'upsert : l'unicite d'une ligne sans societe tient a un index
      // partiel que Prisma ne sait pas designer.
      const superAdmin = await this.prisma.accessRole.findFirst({
        where: { slug: SUPER_ADMIN_SLUG, companyId: null },
        select: { id: true },
      });
      if (superAdmin) {
        await this.prisma.accessRole.update({ where: { id: superAdmin.id }, data });
      } else {
        await this.prisma.accessRole.create({
          data: { ...data, slug: SUPER_ADMIN_SLUG, companyId: null },
        });
      }

      const companies = await this.prisma.company.findMany({ select: { id: true } });
      for (const { id } of companies) await ensureCompanySystemRoles(this.prisma, id);

      // Un deploiement qui change le catalogue change les permissions des
      // roles systeme : les entrees en cache (Redis survit au redemarrage)
      // decriraient l'ancien catalogue.
      const system = await this.prisma.accessRole.findMany({
        where: { isSystem: true },
        select: { id: true },
      });
      await this.principals.invalidateRole(...system.map((r) => r.id));
      this.logger.log(
        `Roles systeme synchronises depuis le catalogue (${companies.length} societe(s))`,
      );
    } catch (err) {
      // La table n'existe pas encore (migration en attente) : le serveur doit
      // demarrer quand meme pour que `/` reponde et que l'exploitant voie le
      // 503 SCHEMA_OUT_OF_DATE, plutot que de refuser de booter.
      this.logger.warn(
        `Synchronisation des roles systeme impossible : ${(err as Error).message}`,
      );
    }
  }

  /** Le catalogue tel que l'interface l'affiche. */
  catalogue() {
    return {
      resources: RESOURCE_LABELS,
      permissions: PERMISSIONS.map((p) => ({
        ...p,
        /** Ouverte a tous AVANT ce lot par omission d'un `@Roles`. */
        contested: CONTESTED_PERMISSIONS.includes(p.key),
      })),
    };
  }

  /**
   * Roles visibles : ceux de la societe (ses roles de base et ses roles
   * personnalises). Un role d'une autre societe n'apparait jamais ; Super
   * Admin (global) n'apparait qu'a un SUPER_ADMIN.
   */
  async findAll(actor: AuthUser, companyId?: string) {
    const scope =
      actor.role === 'SUPER_ADMIN'
        ? companyId
          ? { OR: [{ companyId: null }, { companyId }] }
          : {}
        : { companyId: actor.companyId };

    const roles = await this.prisma.accessRole.findMany({
      where: scope,
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { users: true } } },
    });
    return roles.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      description: r.description,
      companyId: r.companyId,
      isSystem: r.isSystem,
      scopeKind: r.scopeKind,
      permissions: r.permissions,
      customized: r.customized,
      userCount: r._count.users,
    }));
  }

  private async load(id: string) {
    const role = await this.prisma.accessRole.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException('Role introuvable');
    return role;
  }

  /** Permissions effectives de l'acteur, relues en base. Jamais du jeton. */
  private async actorPermissions(actor: AuthUser): Promise<Set<string>> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { roleRef: { select: { permissions: true } } },
    });
    return new Set(user?.roleRef?.permissions ?? []);
  }

  /**
   * ANTI-ESCALADE DE PRIVILEGES.
   *
   * On n'accorde que ce qu'on possede soi-meme. Sans cette regle, `role:manage`
   * serait la permission qui donne toutes les autres : il suffirait de creer un
   * role portant `company:create` et de se l'attribuer.
   *
   * Deux barrieres, volontairement redondantes :
   *   1. toute permission accordee doit figurer dans les siennes ;
   *   2. une permission PLATEFORME ne peut jamais atterrir sur un role de
   *      societe — meme si l'acteur la possede. Ceci tient encore si la
   *      premiere barriere tombe (role mal seede, bug de lecture).
   */
  private async assertMayGrant(
    actor: AuthUser,
    permissions: string[],
    targetCompanyId: string | null,
  ) {
    const unknown = permissions.filter((k) => !isKnownPermission(k));
    if (unknown.length) {
      throw new BadRequestException(
        `Permissions inconnues du catalogue : ${unknown.join(', ')}`,
      );
    }

    if (targetCompanyId !== null) {
      const platform = permissions.filter(isPlatformPermission);
      if (platform.length) {
        throw new ForbiddenException(
          `Permissions reservees a la plateforme, impossibles sur un role de societe : ${platform.join(', ')}`,
        );
      }
    }

    const mine = await this.actorPermissions(actor);
    const missing = permissions.filter((k) => !mine.has(k));
    if (missing.length) {
      throw new ForbiddenException(
        `Vous ne pouvez pas accorder une permission que vous n'avez pas : ${missing.join(', ')}`,
      );
    }
  }

  /**
   * Portee d'un role personnalise.
   *
   * `PLATFORM` est refuse : ce serait s'evader du tenant par la porte RBAC —
   * un CLIENT_ADMIN creerait un role qui traverse les societes sans qu'aucune
   * permission ne soit en cause, puisque la portee des DONNEES ne passe pas par
   * les permissions.
   */
  private assertScopeAllowed(scopeKind: DataScope | undefined): DataScope {
    const scope = scopeKind ?? 'COMPANY';
    if (scope === 'PLATFORM') {
      throw new ForbiddenException(
        "La portee « plateforme » est reservee au role systeme Super Admin",
      );
    }
    return scope;
  }

  async create(data: RoleInput, actor: AuthUser) {
    const name = (data.name ?? '').trim();
    if (!name) throw new BadRequestException('Nom du role requis');

    // Un role personnalise appartient TOUJOURS a une societe : un role sans
    // societe serait un role systeme, et ceux-la vivent dans le code.
    const companyId = resolveTargetCompany(actor, data.companyId);
    const scopeKind = this.assertScopeAllowed(data.scopeKind);
    const permissions = [...new Set(data.permissions ?? [])];
    await this.assertMayGrant(actor, permissions, companyId);

    const exists = await this.prisma.accessRole.findFirst({
      where: { companyId, name },
    });
    if (exists) throw new ConflictException(`Un role « ${name} » existe deja dans cette societe`);
    // Un role de base absent (societe non encore resynchronisee) garde son nom.
    if (COMPANY_SYSTEM_ROLES.some((r) => r.name === name)) {
      throw new ConflictException(`« ${name} » est le nom d'un role de base`);
    }

    const role = await this.prisma.accessRole.create({
      data: {
        // Le slug d'un role personnalise n'a pas de sens metier : il n'existe
        // que pour satisfaire la contrainte d'unicite globale.
        slug: `custom:${companyId}:${name.toLowerCase().replace(/\s+/g, '-')}`,
        name,
        description: data.description ?? null,
        companyId,
        isSystem: false,
        scopeKind,
        permissions,
      },
    });
    await this.audit(actor, 'role.create', {
      companyId,
      targetRoleId: role.id,
      targetRoleName: role.name,
      after: { name: role.name, description: role.description, permissions },
    });
    return role;
  }

  async update(id: string, data: RoleInput, actor: AuthUser) {
    const role = await this.load(id);
    if (role.isSystem) return this.updateSystemRole(role, data, actor);
    this.assertSameCompany(role.companyId, actor);

    const permissions =
      data.permissions !== undefined ? [...new Set(data.permissions)] : role.permissions;
    await this.assertMayGrant(actor, permissions, role.companyId);

    // ANTI-LOCKOUT (2) : on ne se retire pas `role:manage` a soi-meme. Le seul
    // moyen de revenir en arriere serait alors quelqu'un d'autre — et il peut
    // n'y avoir personne d'autre.
    if (await this.wearsRole(actor.id, id)) {
      if (!permissions.includes('role:manage')) {
        throw new ForbiddenException(
          "Vous ne pouvez pas retirer « Gerer les roles » de votre propre role : vous ne pourriez plus le remettre.",
        );
      }
    }

    const name = data.name !== undefined ? data.name.trim() : role.name;
    if (!name) throw new BadRequestException('Nom du role requis');
    if (name !== role.name) {
      const clash = await this.prisma.accessRole.findFirst({
        where: { companyId: role.companyId, name, id: { not: id } },
      });
      if (clash) throw new ConflictException(`Un role « ${name} » existe deja dans cette societe`);
    }

    const updated = await this.prisma.accessRole.update({
      where: { id },
      data: {
        name,
        description: data.description !== undefined ? data.description : role.description,
        permissions,
        ...(data.scopeKind ? { scopeKind: this.assertScopeAllowed(data.scopeKind) } : {}),
      },
    });

    // La portee a change : l'ancre d'isolation des porteurs doit suivre, sinon
    // un « technicien senior » passe en portee societe continuerait d'etre
    // borne a ses machines assignees.
    if (data.scopeKind && data.scopeKind !== role.scopeKind) {
      const holders = await this.prisma.user.findMany({
        where: { roleId: id },
        select: { id: true },
      });
      await this.prisma.user.updateMany({
        where: { roleId: id },
        data: { role: legacyEnumFor(updated.scopeKind, updated.slug) },
      });
      // L'enum vit dans l'entree du COMPTE, pas dans celle du role.
      await this.principals.invalidateUser(...holders.map((u) => u.id));
    }
    await this.principals.invalidateRole(id);

    await this.audit(actor, 'role.update', {
      companyId: role.companyId,
      targetRoleId: id,
      targetRoleName: updated.name,
      before: { name: role.name, description: role.description, permissions: role.permissions },
      after: { name: updated.name, description: updated.description, permissions },
    });
    return updated;
  }

  /**
   * Role de base : seules ses PERMISSIONS (et sa description) changent.
   *
   * Chaque societe a sa copie : la modifier ne touche que cette societe, donc
   * son administrateur (`role:manage`) peut le faire, comme pour un role
   * personnalise. Nom et portee restent ceux du code : l'enum historique et
   * l'isolation des donnees en dependent.
   */
  private async updateSystemRole(
    role: Awaited<ReturnType<RolesService['load']>>,
    data: RoleInput,
    actor: AuthUser,
  ) {
    // ANTI-LOCKOUT (1) : Super Admin detient tout, toujours. Lui retirer un
    // droit pourrait ne laisser personne capable de le lui rendre.
    if (role.slug === SUPER_ADMIN_SLUG) {
      throw new ForbiddenException('Le role Super Admin est verrouille : il detient toutes les permissions.');
    }
    this.assertSameCompany(role.companyId, actor);
    if (
      (data.name !== undefined && data.name.trim() !== role.name) ||
      (data.scopeKind !== undefined && data.scopeKind !== role.scopeKind)
    ) {
      throw new BadRequestException("Le nom et la portee d'un role systeme ne sont pas modifiables.");
    }

    const permissions =
      data.permissions !== undefined ? [...new Set(data.permissions)] : role.permissions;
    await this.assertMayGrant(actor, permissions, role.companyId);
    if ((await this.wearsRole(actor.id, role.id)) && !permissions.includes('role:manage')) {
      throw new ForbiddenException(
        "Vous ne pouvez pas retirer « Gerer les roles » de votre propre role : vous ne pourriez plus le remettre.",
      );
    }

    const updated = await this.prisma.accessRole.update({
      where: { id: role.id },
      data: {
        description: data.description !== undefined ? data.description : role.description,
        permissions,
        customized: true,
      },
    });
    await this.principals.invalidateRole(role.id);
    await this.audit(actor, 'role.update', {
      companyId: role.companyId,
      targetRoleId: role.id,
      targetRoleName: role.name,
      before: { name: role.name, description: role.description, permissions: role.permissions },
      after: { name: updated.name, description: updated.description, permissions },
    });
    return updated;
  }

  /**
   * Remet le role de base d'UNE societe aux permissions et a la description du
   * code. Les autres societes gardent les leurs.
   */
  async resetSystemRole(id: string, actor: AuthUser) {
    const role = await this.load(id);
    const def = SYSTEM_ROLES.find((r) => r.slug === role.slug);
    if (!role.isSystem || !def) {
      throw new BadRequestException('Seul un role systeme peut etre retabli.');
    }
    this.assertSameCompany(role.companyId, actor);
    if (role.slug === SUPER_ADMIN_SLUG) {
      throw new ForbiddenException('Le role Super Admin est verrouille.');
    }
    // Retablir peut retirer `role:manage` a son propre role (s'il avait ete
    // ajoute au-dela du code) : meme regle anti-lockout qu'a l'edition.
    if ((await this.wearsRole(actor.id, id)) && !def.permissions.includes('role:manage')) {
      throw new ForbiddenException(
        "Retablir ce role vous retirerait « Gerer les roles » : demandez-le a un autre administrateur.",
      );
    }
    // Retablir peut aussi AJOUTER des permissions (celles du code que la
    // societe avait retirees) : on n'accorde que ce qu'on possede.
    await this.assertMayGrant(actor, [...def.permissions], role.companyId);
    const permissions = [...def.permissions];
    const updated = await this.prisma.accessRole.update({
      where: { id },
      data: { description: def.description, permissions, customized: false },
    });
    await this.principals.invalidateRole(id);
    await this.audit(actor, 'role.reset', {
      companyId: role.companyId,
      targetRoleId: id,
      targetRoleName: role.name,
      before: { name: role.name, description: role.description, permissions: role.permissions },
      after: { name: updated.name, description: updated.description, permissions },
    });
    return updated;
  }

  async remove(id: string, actor: AuthUser) {
    const role = await this.load(id);
    if (role.isSystem) {
      throw new ForbiddenException('Un role systeme ne peut pas etre supprime.');
    }
    this.assertSameCompany(role.companyId, actor);

    if (await this.wearsRole(actor.id, id)) {
      throw new ForbiddenException(
        'Vous ne pouvez pas supprimer le role que vous portez vous-meme.',
      );
    }
    if (role._count.users > 0) {
      throw new ConflictException(
        `Ce role est porte par ${role._count.users} personne(s). Reassignez-les d'abord.`,
      );
    }

    await this.prisma.accessRole.delete({ where: { id } });
    await this.principals.invalidateRole(id);
    await this.audit(actor, 'role.delete', {
      companyId: role.companyId,
      targetRoleId: id,
      targetRoleName: role.name,
      before: { name: role.name, description: role.description, permissions: role.permissions },
    });
    return { deleted: true };
  }

  /**
   * Attribue un role a quelqu'un.
   *
   * Exige de posseder TOUTES les permissions du role attribue : sans cela, il
   * suffirait de creer un compte et de lui donner un role plus puissant que le
   * sien pour s'y connecter.
   */
  async assign(userId: string, roleId: string, actor: AuthUser) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, companyId: true, roleId: true, roleRef: { select: { name: true } } },
    });
    if (!target) throw new NotFoundException('Utilisateur introuvable');
    if (actor.role !== 'SUPER_ADMIN' && target.companyId !== actor.companyId) {
      throw new NotFoundException('Utilisateur introuvable');
    }

    // ANTI-LOCKOUT (3) : on ne change pas son propre role. C'est le geste par
    // lequel on se retire ses droits sans possibilite de retour.
    if (userId === actor.id) {
      throw new ForbiddenException(
        'Vous ne pouvez pas changer votre propre role. Demandez-le a un autre administrateur.',
      );
    }

    const role = await this.load(roleId);
    // Role de base ou personnalise : il appartient a UNE societe, celle du
    // compte. (Super Admin, seul role global, est refuse juste en dessous.)
    if (role.companyId !== target.companyId) {
      throw new ForbiddenException("Ce role appartient a une autre societe");
    }
    if (role.slug === SUPER_ADMIN_SLUG) {
      throw new ForbiddenException(
        "Le role Super Admin ne s'attribue pas via l'API : il n'existe que par le seed.",
      );
    }
    await this.assertMayGrant(actor, role.permissions, role.companyId);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        roleId,
        // L'enum suit : il n'autorise plus rien, mais TenantPrisma, les rooms
        // socket et le narrowing technicien le lisent encore pour decider
        // QUELLES DONNEES sont visibles.
        role: legacyEnumFor(role.scopeKind, role.slug),
      },
    });
    await this.principals.invalidateUser(userId);

    await this.audit(actor, 'user.role-assign', {
      companyId: target.companyId,
      targetRoleId: roleId,
      targetRoleName: role.name,
      targetUserId: userId,
      targetUserEmail: target.email,
      before: { role: target.roleRef?.name ?? null },
      after: { role: role.name },
    });
    return { assigned: true };
  }

  /** Journal IAM, scope par societe. */
  async auditLog(actor: AuthUser, companyId?: string) {
    const where =
      actor.role === 'SUPER_ADMIN'
        ? companyId
          ? { companyId }
          : {}
        : { companyId: actor.companyId };
    return this.prisma.roleAuditLog.findMany({
      where,
      orderBy: { at: 'desc' },
      take: 200,
    });
  }

  // -- helpers ---------------------------------------------------------------

  private assertSameCompany(roleCompanyId: string | null, actor: AuthUser) {
    if (actor.role === 'SUPER_ADMIN') return;
    if (roleCompanyId !== actor.companyId) {
      // 404 et non 403 : un role d'une autre societe est indiscernable d'un
      // role inexistant, et doit le rester.
      throw new NotFoundException('Role introuvable');
    }
  }

  private async wearsRole(userId: string, roleId: string): Promise<boolean> {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { roleId: true },
    });
    return me?.roleId === roleId;
  }

  private async audit(
    actor: AuthUser,
    action: string,
    entry: {
      companyId?: string | null;
      targetRoleId?: string;
      targetRoleName?: string;
      targetUserId?: string;
      targetUserEmail?: string;
      before?: unknown;
      after?: unknown;
    },
  ) {
    try {
      const me = await this.prisma.user.findUnique({
        where: { id: actor.id },
        select: { email: true },
      });
      await this.prisma.roleAuditLog.create({
        data: {
          action,
          actorId: actor.id,
          // DENORMALISE : le journal doit survivre a la suppression du compte
          // qu'il accuse.
          actorEmail: me?.email ?? actor.id,
          companyId: entry.companyId ?? null,
          targetRoleId: entry.targetRoleId,
          targetRoleName: entry.targetRoleName,
          targetUserId: entry.targetUserId,
          targetUserEmail: entry.targetUserEmail,
          before: (entry.before ?? null) as never,
          after: (entry.after ?? null) as never,
        },
      });
    } catch (err) {
      // Best effort : une panne du journal ne doit pas annuler l'action, mais
      // elle doit se voir.
      this.logger.error(`Journal IAM indisponible (${action}) : ${(err as Error).message}`);
    }
  }
}
