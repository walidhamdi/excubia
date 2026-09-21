import { Controller, Post, Get, Body, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { Public } from './public.decorator';
import { CurrentUser } from './current-user.decorator';
import { readRequestContext } from './auth-audit.service';
import type { AuthUser } from './auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { changePasswordSchema, loginSchema, logoutSchema, refreshSchema, verifyPasswordSchema } from '../common/schemas';
import { NoPermissionRequired } from '../rbac/permissions.guard';

/**
 * Plafonds STRICTS sur les routes d'identification.
 *
 * Le verrouillage progressif (`LoginAttemptRegistry`) et ce plafond ne font
 * pas le meme travail : le verrou vise UNE cible (ce compte, cette IP) apres
 * 5 echecs ; le plafond borne le DEBIT quoi qu'il arrive.
 *
 * POURQUOI 60 ET NON 10. Le plafond porte sur l'IP, et une usine sort par UNE
 * adresse publique : trente tablettes derriere le meme NAT partagent le
 * compteur. A 10/min, la onzieme personne d'une releve d'equipe se voit
 * refuser une connexion parfaitement legitime — le premier essai de ce lot
 * l'a montre en verrouillant sa propre suite de tests.
 *
 * Cela n'affaiblit pas la protection : la force brute est deja bornee bien
 * plus bas par le verrou par IP (5 echecs -> 30 s, puis 2 min, puis 15 min),
 * soit ~5 essais par demi-minute. Le plafond ne sert qu'a arreter une salve.
 */
const LOGIN_THROTTLE = { auth: { limit: 60, ttl: 60_000 } };
/**
 * Le rafraichissement est plus permissif : c'est une operation NORMALE, qu'un
 * onglet legitime declenche toutes les 15 minutes. Trop bas, on deconnecterait
 * quelqu'un qui a simplement plusieurs onglets ouverts.
 */
const REFRESH_THROTTLE = { auth: { limit: 30, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(LOGIN_THROTTLE)
  @Post('login')
  login(@ValidatedBody(loginSchema) data: { email: string; password: string }, @Req() req: Request) {
    return this.authService.login(data?.email, data?.password, readRequestContext(req));
  }

  /**
   * Echange un refresh token contre une session neuve.
   *
   * `@Public()` au sens du JWT : l'access token est justement expire quand on
   * appelle cette route. L'authentification se fait par le refresh token lui-
   * meme, verifie en base — porteur unique, a usage unique.
   */
  @Public()
  @Throttle(REFRESH_THROTTLE)
  @Post('refresh')
  refresh(@ValidatedBody(refreshSchema) data: { refreshToken: string }, @Req() req: Request) {
    return this.authService.refresh(data?.refreshToken, readRequestContext(req));
  }

  /** Ferme la session de CET appareil (revoque la famille du jeton presente). */
  @NoPermissionRequired("self-service : on ferme SA session")
  @Post('logout')
  logout(
    @CurrentUser() user: AuthUser,
    @ValidatedBody(logoutSchema) data: { refreshToken?: string },
    @Req() req: Request,
  ) {
    return this.authService.logout(data?.refreshToken, user.id, readRequestContext(req));
  }

  /** « Deconnecter tous mes appareils ». */
  @NoPermissionRequired("self-service : on ferme SES sessions")
  @Post('logout-all')
  logoutAll(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.authService.logoutAll(user.id, readRequestContext(req));
  }

  @Throttle(LOGIN_THROTTLE)
  @NoPermissionRequired("self-service : son propre mot de passe")
  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @ValidatedBody(changePasswordSchema) data: { currentPassword: string; newPassword: string },
    @Req() req: Request,
  ) {
    return this.authService.changePassword(
      user.id,
      data?.currentPassword,
      data?.newPassword,
      readRequestContext(req),
    );
  }

  // Guarded like every other route now: JwtAuthGuard has already verified the
  // token and reloaded the user, so the handler no longer parses the header
  // itself. Same response shape as before, plus companyId / company.
  @NoPermissionRequired("self-service : son propre profil")
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.profile(user.id);
  }

  /**
   * Confirmation d'une action sensible. Ne passe PLUS par `login()` : cela
   * emettait une session complete a chaque confirmation, et alimenterait
   * desormais les compteurs de verrouillage — on pouvait se verrouiller en
   * confirmant maladroitement une suppression.
   */
  @Throttle(LOGIN_THROTTLE)
  @NoPermissionRequired("self-service : confirmation d'identite")
  @Post('verify-password')
  verifyPassword(@CurrentUser() user: AuthUser, @ValidatedBody(verifyPasswordSchema) data: { password: string }) {
    return this.authService.verifyPassword(user.id, data?.password);
  }
}
