import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService, type IssuedSession } from './token.service';
import { AuthAuditService, type RequestContext } from './auth-audit.service';
import { LoginAttemptRegistry } from './login-attempt.registry';
import { PrincipalService } from './principal.service';
import {
  BCRYPT_COST,
  assertPasswordPolicy,
  isBcryptHash,
  needsRehash,
} from './password.policy';

/**
 * Hache jetable, sur un mot de passe aleatoire que personne ne connait. Sert
 * uniquement a consommer le meme temps CPU qu'une vraie comparaison quand le
 * compte n'existe pas.
 */
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.9pLKPOEOe7l1KY2r7Kx9ZmzZ4qJ2XZO';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private tokens: TokenService,
    private audit: AuthAuditService,
    private attempts: LoginAttemptRegistry,
    private principals: PrincipalService,
  ) {}

  async login(email: string, password: string, ctx: RequestContext = {}) {
    // Message UNIQUE pour tout refus d'identification. Distinguer « email
    // inconnu » de « mot de passe faux » livre gratuitement la liste des
    // comptes existants.
    const refuse = () => new UnauthorizedException('Email ou mot de passe incorrect');
    if (!email || !password) throw refuse();

    // Le verrou est consulte AVANT le bcrypt : un compte verrouille ne doit
    // pas couter un hachage, sinon le verrou devient lui-meme le levier de
    // deni de service qu'il est cense empecher.
    const lock = await this.attempts.check(email, ctx.ip);
    if (lock.locked) {
      await this.audit.record({
        event: 'login.locked',
        email,
        detail: `verrouille encore ${lock.retryAfterSec}s`,
        ctx,
      });
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Trop de tentatives. Reessayez dans ${lock.retryAfterSec} seconde(s).`,
          retryAfter: lock.retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email } });

    // Compte inconnu : on compare quand meme contre un hache factice. Sans ce
    // leurre, un email inexistant repondrait en ~1 ms la ou un email connu
    // repondrait en ~250 ms — le temps de reponse enumererait les comptes que
    // le message uniforme protege.
    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH);
      await this.attempts.fail(email, ctx.ip);
      await this.audit.record({ event: 'login.failure', email, detail: 'compte inconnu', ctx });
      throw refuse();
    }

    // Les mots de passe en clair ne sont plus acceptes. La migration paresseuse
    // du batch 2 est terminee (verifie : 0 ligne non-bcrypt en base). Elle
    // n'etait pas seulement du code mort — sa branche `stocke === saisi`
    // authentifiait en clair TOUTE valeur sans prefixe bcrypt, y compris une
    // valeur posee un jour par un UPDATE SQL direct.
    if (!isBcryptHash(user.password)) {
      this.logger.error(
        `Compte ${user.email} : mot de passe non hache en base — connexion refusee. ` +
          `Reinitialisez-le via PUT /users/:id.`,
      );
      await this.attempts.fail(email, ctx.ip);
      await this.audit.record({
        event: 'login.failure',
        email,
        userId: user.id,
        companyId: user.companyId,
        detail: 'mot de passe non hache en base',
        ctx,
      });
      throw refuse();
    }

    if (!(await bcrypt.compare(password, user.password))) {
      await this.attempts.fail(email, ctx.ip);
      await this.audit.record({
        event: 'login.failure',
        email,
        userId: user.id,
        companyId: user.companyId,
        detail: 'mot de passe incorrect',
        ctx,
      });
      throw refuse();
    }

    if (!user.isActive) {
      await this.audit.record({
        event: 'login.failure',
        email,
        userId: user.id,
        companyId: user.companyId,
        detail: 'compte desactive',
        ctx,
      });
      throw new UnauthorizedException('Compte desactive');
    }

    if (user.companyId && !(await this.principals.isCompanyActive(user.companyId))) {
      await this.audit.record({
        event: 'login.failure',
        email,
        userId: user.id,
        companyId: user.companyId,
        detail: 'societe desactivee',
        ctx,
      });
      throw new UnauthorizedException('Societe desactivee');
    }

    // Remontee de cout transparente : le mot de passe vient d'etre prouve, on
    // dispose donc du clair juste le temps de le rehacher au cout courant. Les
    // comptes crees avant le passage a 12 se mettent a niveau tout seuls, sans
    // reinitialisation ni intervention.
    if (needsRehash(user.password)) {
      try {
        const upgraded = await bcrypt.hash(password, BCRYPT_COST);
        await this.prisma.user.update({ where: { id: user.id }, data: { password: upgraded } });
        this.logger.log(`Cout bcrypt de ${user.email} releve a ${BCRYPT_COST}`);
      } catch (err) {
        // La connexion reussit quand meme ; la prochaine reessaiera.
        this.logger.error(`Rehachage de ${user.email} echoue: ${(err as Error).message}`);
      }
    }

    await this.attempts.succeed(email);
    const session = await this.tokens.issueSession(
      { id: user.id, email: user.email, role: user.role, companyId: user.companyId },
      ctx,
    );
    await this.audit.record({
      event: 'login.success',
      email,
      userId: user.id,
      companyId: user.companyId,
      ctx,
    });

    return {
      // `token` est CONSERVE — le dashboard, le mobile et le simulateur le
      // lisent. Il porte desormais l'access token : meme nom, duree plus
      // courte. Un client qui ignore `refreshToken` degrade vers une
      // reconnexion toutes les 15 minutes, il ne casse pas.
      token: session.accessToken,
      ...session,
      user: await this.profile(user.id),
    };
  }

  /** Echange un refresh token contre une session neuve. */
  refresh(refreshToken: string, ctx: RequestContext): Promise<IssuedSession> {
    return this.tokens.rotate(refreshToken, ctx);
  }

  logout(refreshToken: string | undefined, userId: string, ctx: RequestContext) {
    return this.tokens.logout(refreshToken, userId, ctx);
  }

  async logoutAll(userId: string, ctx: RequestContext) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, companyId: true },
    });
    if (!user) throw new UnauthorizedException('Utilisateur inconnu');
    return this.tokens.logoutAll(userId, user.email, user.companyId, ctx);
  }

  /**
   * Changement de mot de passe par son proprietaire.
   *
   * L'actuel est exige meme si l'appelant est deja authentifie : un access
   * token vole donnerait sinon le moyen de s'approprier definitivement le
   * compte, ce qui est exactement ce que sa duree courte cherche a eviter.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ctx: RequestContext,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Utilisateur inconnu');

    if (!isBcryptHash(user.password) || !(await bcrypt.compare(currentPassword, user.password))) {
      await this.audit.record({
        event: 'login.failure',
        email: user.email,
        userId,
        companyId: user.companyId,
        detail: 'mot de passe actuel incorrect (changement refuse)',
        ctx,
      });
      throw new UnauthorizedException('Mot de passe actuel incorrect');
    }

    assertPasswordPolicy(newPassword);
    if (await bcrypt.compare(newPassword, user.password)) {
      throw new BadRequestException("Le nouveau mot de passe doit differer de l'actuel");
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { password: await bcrypt.hash(newPassword, BCRYPT_COST) },
    });

    // Toutes les sessions tombent, y compris celle en cours. C'est le geste de
    // quelqu'un qui se croit compromis : s'il ne deconnecte pas l'intrus, il
    // ne sert a rien.
    const revoked = await this.tokens.revokeAllForUser(userId, 'password-changed');
    await this.audit.record({
      event: 'password.changed',
      email: user.email,
      userId,
      companyId: user.companyId,
      detail: `${revoked} session(s) fermee(s)`,
      ctx,
    });
    return { changed: true, sessionsRevoked: revoked };
  }

  /**
   * Verifie le mot de passe de l'appelant, sans ouvrir de session.
   *
   * Sert aux confirmations sensibles du dashboard. Passait auparavant par
   * `login()`, ce qui EMETTAIT une session complete a chaque confirmation —
   * et, depuis ce lot, incrementerait les compteurs de verrouillage : on
   * pouvait se verrouiller en confirmant maladroitement une suppression.
   */
  async verifyPassword(userId: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Utilisateur inconnu');
    const valid = isBcryptHash(user.password) && (await bcrypt.compare(password, user.password));
    return { valid, userId: user.id, userName: user.name };
  }

  /**
   * The authenticated user's own profile. Called by `GET /auth/me` with the id
   * that JwtAuthGuard already authenticated, so it does no token handling of
   * its own.
   */
  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        company: { select: { id: true, name: true, slug: true } },
        roleRef: { select: { id: true, name: true, permissions: true } },
      },
    });
    if (!user) throw new UnauthorizedException('Utilisateur inconnu');
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      // Conserve : l'ancre d'isolation, que le front affiche encore par
      // endroits. Ce n'est plus ce qui decide de quoi que ce soit.
      role: user.role,
      zone: user.zone,
      skills: user.skills,
      companyId: user.companyId,
      company: user.company,
      roleId: user.roleId,
      roleName: user.roleRef?.name ?? null,
      // L'interface masque ce qui echouerait. Sans role attribue, aucune
      // permission — et donc une interface qui ne propose rien, ce qui est la
      // bonne reponse a un compte mal configure.
      permissions: user.roleRef?.permissions ?? [],
    };
  }
}
