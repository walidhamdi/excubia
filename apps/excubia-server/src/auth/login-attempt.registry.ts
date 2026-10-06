import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { REDIS_CLIENT, type RedisClient } from '../redis/redis.module';

/**
 * Verrouillage progressif des tentatives de connexion.
 *
 * EN MEMOIRE ou dans REDIS, jamais en base — et c'est un choix, pas un
 * raccourci :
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
 * Redis, quand il est configure, fait partager les compteurs aux replicas :
 * sinon un attaquant repartit ses essais entre instances, et chaque instance
 * n'en voit qu'une fraction. Redis indisponible, on retombe sur la memoire —
 * un verrou local vaut mieux que pas de verrou.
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

/**
 * `registerFailure` en une seule operation atomique cote Redis : des essais
 * PARALLELES (la forme meme d'une attaque) ne doivent pas se marcher dessus
 * entre la lecture du compteur et son ecriture. Renvoie `lockedUntil`.
 */
const REGISTER_FAILURE_LUA = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local threshold = tonumber(ARGV[3])
local failures = tonumber(redis.call('HGET', KEYS[1], 'f') or '0')
local last = tonumber(redis.call('HGET', KEYS[1], 'l') or '0')
if failures > 0 and now - last < window then failures = failures + 1 else failures = 1 end
local lockedUntil = 0
if failures >= threshold then
  local step = math.min(failures - threshold, tonumber(ARGV[4]) - 1)
  lockedUntil = now + tonumber(ARGV[5 + step])
end
redis.call('HSET', KEYS[1], 'f', failures, 'u', lockedUntil, 'l', now)
redis.call('PEXPIRE', KEYS[1], math.max(window, lockedUntil - now))
return lockedUntil
`;

/** Prefixe Redis des compteurs ; le prefixe global du client s'y ajoute. */
const REDIS_PREFIX = 'lock:';

const UNLOCKED: LockStatus = { locked: false, retryAfterSec: 0 };

@Injectable()
export class LoginAttemptRegistry {
  private readonly logger = new Logger(LoginAttemptRegistry.name);
  private readonly attempts = new Map<string, AttemptState>();

  constructor(
    // Optionnel : les tests unitaires construisent le registre sans module.
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: RedisClient = null,
  ) {}

  /** Une cle par dimension : l'email et l'IP ne se melangent pas. */
  private static accountKey(email: string) {
    return `account:${email.toLowerCase()}`;
  }
  private static ipKey(ip: string) {
    return `ip:${ip}`;
  }

  private async status(key: string, now: number): Promise<LockStatus> {
    if (this.redis) {
      try {
        const raw = await this.redis.hget(REDIS_PREFIX + key, 'u');
        return toStatus(raw ? Number(raw) : 0, now);
      } catch (err) {
        this.redisDown(err);
      }
    }
    return toStatus(this.attempts.get(key)?.lockedUntil ?? 0, now);
  }

  /**
   * Le verrou le plus contraignant des deux dimensions.
   *
   * Consulte AVANT toute verification de mot de passe : un compte verrouille
   * ne doit pas consommer un bcrypt, sinon le verrou lui-meme devient le
   * levier de deni de service qu'il est cense empecher.
   */
  async check(email: string, ip?: string, now = Date.now()): Promise<LockStatus> {
    const [account, address] = await Promise.all([
      this.status(LoginAttemptRegistry.accountKey(email), now),
      ip ? this.status(LoginAttemptRegistry.ipKey(ip), now) : UNLOCKED,
    ]);
    return account.retryAfterSec >= address.retryAfterSec ? account : address;
  }

  private async registerFailure(key: string, now: number): Promise<boolean> {
    if (this.redis) {
      try {
        const lockedUntil = (await this.redis.eval(
          REGISTER_FAILURE_LUA,
          1,
          REDIS_PREFIX + key,
          now,
          ATTEMPT_WINDOW_MS,
          LOCKOUT_THRESHOLD,
          LOCKOUT_STEPS_MS.length,
          ...LOCKOUT_STEPS_MS,
        )) as number;
        return lockedUntil > now;
      } catch (err) {
        this.redisDown(err);
      }
    }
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
  async fail(email: string, ip?: string, now = Date.now()): Promise<boolean> {
    const [lockedAccount, lockedIp] = await Promise.all([
      this.registerFailure(LoginAttemptRegistry.accountKey(email), now),
      ip ? this.registerFailure(LoginAttemptRegistry.ipKey(ip), now) : false,
    ]);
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
  async succeed(email: string): Promise<void> {
    const key = LoginAttemptRegistry.accountKey(email);
    this.attempts.delete(key);
    if (!this.redis) return;
    try {
      await this.redis.del(REDIS_PREFIX + key);
    } catch (err) {
      this.redisDown(err);
    }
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

  /** Tests seulement. Avec Redis, efface aussi les compteurs partages. */
  async reset(): Promise<void> {
    this.attempts.clear();
    if (!this.redis) return;
    // SCAN ne recoit pas le prefixe du client : on le pose soi-meme, puis on
    // le retire avant DEL, qui, lui, le rajoute.
    const prefix = this.redis.options.keyPrefix ?? '';
    let cursor = '0';
    do {
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}${REDIS_PREFIX}*`, 'COUNT', 500);
      cursor = next;
      if (keys.length) await this.redis.del(...keys.map((k) => k.slice(prefix.length)));
    } while (cursor !== '0');
  }

  private redisDown(err: unknown) {
    this.logger.warn(`Verrouillage en memoire (Redis : ${(err as Error).message})`);
  }
}

function toStatus(lockedUntil: number, now: number): LockStatus {
  if (lockedUntil <= now) return UNLOCKED;
  return { locked: true, retryAfterSec: Math.ceil((lockedUntil - now) / 1000) };
}
