import { Injectable, Logger } from '@nestjs/common';

/**
 * Verrouillage progressif des tentatives de connexion.
 *
 * EN MEMOIRE, pas en base — et c'est un choix, pas un raccourci :
 *
 *   - un verrou est ephemere par nature ; le PERSISTER, c'est persister
 *     l'echec de quelqu'un qui a simplement mal tape ;
 *   - ecrire en base a chaque echec offre a l'attaquant une ecriture disque
 *     gratuite par requete, c'est-a-dire un levier de deni de service ;
 *   - un redemarrage remet les compteurs a zero. C'est acceptable : un
 *     attaquant ne provoque pas les redemarrages du serveur, et la TRACE, elle,
 *     reste — `AuthAuditLog` persiste chaque echec et chaque verrouillage.
 *
 * Deux compteurs INDEPENDANTS :
 *   - par COMPTE, contre le forcage d'un mot de passe sur une cible connue ;
 *   - par IP, contre le balayage de nombreux comptes depuis un meme point.
 *
 * Les deux sont necessaires. Le compteur par compte seul laisserait passer la
 * pulverisation (un essai sur mille comptes) ; le compteur par IP seul serait
 * contourne par un attaquant distribue, mais protegerait quand meme sa cible
 * grace au premier.
 */

/** Nombre d'echecs tolere avant le premier verrouillage. */
export const LOCKOUT_THRESHOLD = 5;

/**
 * Duree du verrou, par palier. Chaque echec supplementaire au-dela du seuil
 * fait monter d'un cran ; le dernier palier se repete.
 *
 * Progressif et non fixe : 30 s ne gene pas un humain qui s'est trompe, mais
 * divise deja par ~60 le debit d'un automate. 15 minutes rendent la force
 * brute sans objet, tout en restant supportables pour l'operateur qui a
 * vraiment oublie son mot de passe.
 */
export const LOCKOUT_STEPS_MS = [30_000, 120_000, 900_000];

/** Au-dela, la serie est consideree terminee et le compteur repart de zero. */
const ATTEMPT_WINDOW_MS = 900_000;

/** Borne du nombre de cles suivies — un registre en memoire ne doit pas croitre sans fin. */
const MAX_TRACKED_KEYS = 10_000;

interface AttemptState {
  failures: number;
  lockedUntil: number;
  lastFailureAt: number;
}

export interface LockStatus {
  locked: boolean;
  /** Secondes restantes, pour l'en-tete `Retry-After`. */
  retryAfterSec: number;
}

@Injectable()
export class LoginAttemptRegistry {
  private readonly logger = new Logger(LoginAttemptRegistry.name);
  private readonly attempts = new Map<string, AttemptState>();

  /** Une cle par dimension : l'email et l'IP ne se melangent pas. */
  private static accountKey(email: string) {
    return `account:${email.toLowerCase()}`;
  }
  private static ipKey(ip: string) {
    return `ip:${ip}`;
  }

  private status(key: string, now: number): LockStatus {
    const state = this.attempts.get(key);
    if (!state || state.lockedUntil <= now) return { locked: false, retryAfterSec: 0 };
    return {
      locked: true,
      retryAfterSec: Math.ceil((state.lockedUntil - now) / 1000),
    };
  }

  /**
   * Le verrou le plus contraignant des deux dimensions.
   *
   * Consulte AVANT toute verification de mot de passe : un compte verrouille
   * ne doit pas consommer un bcrypt, sinon le verrou lui-meme devient le
   * levier de deni de service qu'il est cense empecher.
   */
  check(email: string, ip?: string, now = Date.now()): LockStatus {
    const account = this.status(LoginAttemptRegistry.accountKey(email), now);
    const address = ip ? this.status(LoginAttemptRegistry.ipKey(ip), now) : { locked: false, retryAfterSec: 0 };
    return account.retryAfterSec >= address.retryAfterSec ? account : address;
  }

  private registerFailure(key: string, now: number): boolean {
    const previous = this.attempts.get(key);
    // Serie interrompue : on repart de zero plutot que d'accumuler les echecs
    // d'hier avec ceux d'aujourd'hui.
    const failures =
      previous && now - previous.lastFailureAt < ATTEMPT_WINDOW_MS ? previous.failures + 1 : 1;

    let lockedUntil = 0;
    if (failures >= LOCKOUT_THRESHOLD) {
      const step = Math.min(failures - LOCKOUT_THRESHOLD, LOCKOUT_STEPS_MS.length - 1);
      lockedUntil = now + LOCKOUT_STEPS_MS[step];
    }

    this.evictIfNeeded();
    this.attempts.set(key, { failures, lockedUntil, lastFailureAt: now });
    return lockedUntil > now;
  }

  /** Enregistre un echec sur les deux dimensions. Renvoie true si un verrou vient de tomber. */
  fail(email: string, ip?: string, now = Date.now()): boolean {
    const lockedAccount = this.registerFailure(LoginAttemptRegistry.accountKey(email), now);
    const lockedIp = ip ? this.registerFailure(LoginAttemptRegistry.ipKey(ip), now) : false;
    if (lockedAccount || lockedIp) {
      this.logger.warn(
        `Verrouillage apres echecs repetes — compte=${email.toLowerCase()} ip=${ip ?? 'inconnue'}`,
      );
    }
    return lockedAccount || lockedIp;
  }

  /**
   * Succes : on efface le compteur du COMPTE, pas celui de l'IP.
   *
   * Sinon un attaquant possedant un compte valide s'en servirait comme
   * remise a zero entre deux salves contre les autres.
   */
  succeed(email: string): void {
    this.attempts.delete(LoginAttemptRegistry.accountKey(email));
  }

  /** Purge des entrees devenues sans objet, quand le registre atteint sa borne. */
  private evictIfNeeded(now = Date.now()): void {
    if (this.attempts.size < MAX_TRACKED_KEYS) return;
    for (const [key, state] of this.attempts) {
      if (state.lockedUntil <= now && now - state.lastFailureAt > ATTEMPT_WINDOW_MS) {
        this.attempts.delete(key);
      }
    }
    // Toujours saturee apres purge : la charge est anormale. On vide plutot
    // que de grossir sans fin — au pire quelques verrous sautent, la trace
    // reste en base.
    if (this.attempts.size >= MAX_TRACKED_KEYS) {
      this.logger.warn('Registre de tentatives sature — remise a zero');
      this.attempts.clear();
    }
  }

  /** Tests seulement. */
  reset(): void {
    this.attempts.clear();
  }
}
