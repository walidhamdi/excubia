import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Cron, CronExpression } from '@nestjs/schedule';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AppConfig } from '../config/configuration';
import { accessSignOptions } from './jwt-options';
import { AuthAuditService, type RequestContext } from './auth-audit.service';
import { QueueService } from '../queue/queue.service';

/** 32 octets aleatoires : 2^256 possibilites, indevinable par construction. */
const REFRESH_TOKEN_BYTES = 32;

/**
 * Le refresh token est stocke en SHA-256, pas en bcrypt.
 *
 * Bcrypt est lent EXPRES, pour rendre couteuse la force brute sur un secret
 * choisi par un humain — donc pris dans un espace minuscule. Un refresh token
 * est 32 octets tires au hasard : le forcer est deja impossible, et le cout
 * bcrypt ne ferait que ralentir chaque rafraichissement legitime. SHA-256
 * suffit a ce qu'une fuite de la table ne livre aucune session.
 */
const hashToken = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

/** `7d` / `12h` / `30m` -> millisecondes. */
const parseDuration = (value: string): number => {
  const match = /^(\d+)(m|h|d)$/.exec(value.trim());
  if (!match) throw new Error(`Duree invalide: ${value}`);
  const amount = Number(match[1]);
  const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]]!;
  return amount * unit;
};

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  /** Secondes avant expiration de l'access token — le client s'en sert pour anticiper. */
  expiresIn: number;
}

interface SessionUser {
  id: string;
  email: string;
  role: string;
  companyId: string | null;
}

/**
 * Cycle de vie des sessions.
 *
 * Deux jetons, deux roles distincts :
 *
 *   - l'ACCESS token est un JWT court, verifie sans aucun acces base. C'est ce
 *     qui rend l'API rapide, et c'est aussi pourquoi il n'est pas revocable :
 *     rien n'est consulte a sa verification. Sa duree de vie EST sa fenetre de
 *     compromission, d'ou 15 minutes.
 *
 *   - le REFRESH token est une valeur aleatoire opaque, stockee hachee. Il ne
 *     donne acces a rien : il sert uniquement a obtenir un access token. Il est
 *     revocable a tout instant, et sa reutilisation est detectee.
 *
 * La ROTATION est ce qui rend la detection possible. Chaque rafraichissement
 * consomme le refresh token et en emet un nouveau dans la meme FAMILLE. Un
 * token consomme qui ressert signifie donc qu'il en existe une copie.
 *
 * On ne peut pas savoir si c'est le voleur ou la victime qui la presente —
 * alors on revoque la famille entiere. Le voleur perd l'acces ; la victime est
 * deconnectee et se reconnecte, ce qui la previent. Deconnecter tout le monde
 * est la seule reaction sure quand on ignore qui est qui.
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly jwtConfig: AppConfig['jwt'];
  private readonly refreshTtlMs: number;

  constructor(
    // Client BRUT, deliberement : une session se cree et se revoque avant tout
    // contexte tenant, et la detection de reutilisation doit pouvoir atteindre
    // la famille meme si son proprietaire a change de societe.
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuthAuditService,
    config: ConfigService<AppConfig, true>,
    private readonly queue: QueueService,
  ) {
    this.jwtConfig = config.get('jwt', { infer: true });
    this.refreshTtlMs = parseDuration(this.jwtConfig.refreshExpiresIn);
  }

  /**
   * Purge des refresh tokens expires, chaque nuit a 3 h.
   *
   * AVEC BullMQ : travail periodique UNIQUE pour tout le cluster — un `@Cron`
   * tournerait sur chaque replica. SANS : le `@Cron` ci-dessous, gate par
   * `queue.enabled`, fait le travail sur ce seul processus, comme avant.
   */
  async onModuleInit() {
    await this.queue.schedule('refresh-token-purge', () => this.purgeExpired(), { pattern: '0 0 3 * * *' });
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async onPurgeExpiredTick() {
    if (this.queue.enabled) return;
    await this.purgeExpired();
  }

  /** Secondes de validite de l'access token, pour le client. */
  private accessTtlSeconds(): number {
    const match = /^(\d+)(s|m)$/.exec(this.jwtConfig.accessExpiresIn);
    if (!match) return 900;
    return Number(match[1]) * (match[2] === 'm' ? 60 : 1);
  }

  signAccessToken(user: Pick<SessionUser, 'id' | 'role' | 'companyId'>): string {
    // Le contenu reste MINIMAL et purement informatif. Aucune decision
    // d'autorisation ne le lit : JwtAuthGuard recharge role et societe depuis
    // la base a chaque requete. Un jeton ne peut donc pas porter de privileges
    // perimes.
    return this.jwt.sign(
      { id: user.id, role: user.role, companyId: user.companyId },
      accessSignOptions(this.jwtConfig),
    );
  }

  /** Ouvre une session neuve : nouvelle famille, premier refresh token. */
  async issueSession(user: SessionUser, ctx: RequestContext): Promise<IssuedSession> {
    const refreshToken = await this.mint(user.id, randomUUID(), ctx);
    return {
      accessToken: this.signAccessToken(user),
      refreshToken,
      expiresIn: this.accessTtlSeconds(),
    };
  }

  private async mint(
    userId: string,
    familyId: string,
    ctx: RequestContext,
  ): Promise<string> {
    const raw = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
        userAgent: ctx.userAgent,
        ip: ctx.ip,
      },
    });
    return raw;
  }

  /**
   * Echange un refresh token contre une session neuve.
   *
   * Message d'erreur IDENTIQUE dans tous les cas de refus — jeton inconnu,
   * expire, revoque, reutilise, compte desactive. Distinguer renseignerait
   * gratuitement qui essaie : « revoque » confirmerait que le jeton a existe.
   */
  async rotate(rawToken: string, ctx: RequestContext): Promise<IssuedSession> {
    const invalid = () => new UnauthorizedException('Session invalide');
    if (!rawToken) throw invalid();

    const tokenHash = hashToken(rawToken);

    // Consommation ATOMIQUE. Le `revokedAt: null` fait partie du WHERE, donc
    // c'est la base qui arbitre : sur deux requetes concurrentes portant le
    // meme jeton, exactement une voit `count === 1`. Un `findUnique` suivi
    // d'un `update` laisserait les deux passer.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'rotated' },
    });

    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            companyId: true,
            isActive: true,
            company: { select: { isActive: true } },
          },
        },
      },
    });
    if (!existing) throw invalid();

    if (claimed.count === 0) {
      // Le jeton existe mais etait DEJA consomme : il en circule une copie.
      // On ignore laquelle des deux presentations est legitime, donc on coupe
      // la branche entiere.
      await this.revokeFamily(existing.familyId, 'reuse-detected');
      await this.audit.record({
        event: 'token.reuse-detected',
        email: existing.user.email,
        userId: existing.userId,
        companyId: existing.user.companyId,
        detail: `famille ${existing.familyId} revoquee`,
        ctx,
      });
      this.logger.warn(
        `Reutilisation d'un refresh token detectee (user ${existing.userId}) — famille ${existing.familyId} revoquee`,
      );
      throw invalid();
    }

    if (existing.expiresAt.getTime() <= Date.now()) throw invalid();

    // Le compte est relu ICI et non deduit du jeton : un compte desactive
    // depuis l'emission ne doit pas pouvoir prolonger sa session.
    if (!existing.user.isActive) {
      await this.revokeFamily(existing.familyId, 'account-disabled');
      throw invalid();
    }
    // Meme regle pour la SOCIETE : une societe desactivee ne prolonge
    // aucune session de ses comptes.
    if (existing.user.company && !existing.user.company.isActive) {
      await this.revokeFamily(existing.familyId, 'company-disabled');
      throw invalid();
    }

    const refreshToken = await this.mint(existing.userId, existing.familyId, ctx);
    await this.audit.record({
      event: 'token.refresh',
      email: existing.user.email,
      userId: existing.userId,
      companyId: existing.user.companyId,
      ctx,
    });

    return {
      accessToken: this.signAccessToken(existing.user),
      refreshToken,
      expiresIn: this.accessTtlSeconds(),
    };
  }

  /** Revoque tous les jetons encore vivants d'une famille. */
  private async revokeFamily(familyId: string, reason: string): Promise<number> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return count;
  }

  /**
   * Deconnexion d'UN appareil.
   *
   * Revoque la famille et non le seul jeton presente : le client detient
   * peut-etre deja son successeur (une rotation a pu aboutir entre-temps), et
   * ne revoquer que la feuille laisserait la session vivante. Se deconnecter
   * doit fermer la session, pas sa derniere page.
   */
  async logout(rawToken: string | undefined, userId: string, ctx: RequestContext): Promise<{ revoked: number }> {
    if (!rawToken) return { revoked: 0 };
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: { select: { email: true, companyId: true } } },
    });
    // Un jeton d'autrui ne ferme pas la session d'autrui.
    if (!token || token.userId !== userId) return { revoked: 0 };

    const revoked = await this.revokeFamily(token.familyId, 'logout');
    await this.audit.record({
      event: 'logout',
      email: token.user.email,
      userId,
      companyId: token.user.companyId,
      ctx,
    });
    return { revoked };
  }

  /** « Deconnecter tous mes appareils » — toutes familles confondues. */
  async logoutAll(userId: string, email: string, companyId: string | null, ctx: RequestContext) {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'logout-all' },
    });
    await this.audit.record({
      event: 'logout-all',
      email,
      userId,
      companyId,
      detail: `${count} session(s) fermee(s)`,
      ctx,
    });
    return { revoked: count };
  }

  /**
   * Change de mot de passe => toutes les sessions tombent.
   *
   * C'est le geste que fait quelqu'un qui se croit compromis. S'il ne
   * deconnecte pas l'intrus, il ne sert a rien.
   */
  async revokeAllForUser(userId: string, reason: string): Promise<number> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return count;
  }

  /**
   * Purge quotidienne.
   *
   * Les jetons revoques sont gardes 30 jours apres expiration, pas supprimes
   * aussitot : c'est ce qui permet de repondre « ce jeton a bien ete revoque
   * le 3, pour reutilisation » lors d'une enquete. Passe ce delai ils
   * n'apprennent plus rien et n'occupent que de la place.
   */
  async purgeExpired(): Promise<void> {
    const cutoff = new Date(Date.now() - 30 * 86_400_000);
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    if (count > 0) this.logger.log(`${count} refresh token(s) expire(s) purge(s)`);
  }
}
