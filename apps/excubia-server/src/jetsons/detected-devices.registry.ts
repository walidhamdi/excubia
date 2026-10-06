import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { REDIS_CLIENT, type RedisClient } from '../redis/redis.tokens';
import { JETSON_OFFLINE_AFTER_MS } from './jetson-status';

/**
 * Boitiers vus sur le reseau mais PAS ENCORE CONFIGURES — en memoire, jamais
 * en base.
 *
 * Un appareil qui se presente avec un matricule qu'Excubia ne connait pas ne
 * cree plus de ligne. Auparavant il en creait une (`UNALLOCATED`), ce qui
 * produisait des enregistrements orphelins : un boitier reflashe, un
 * simulateur relance, un matricule mal recopie laissaient chacun derriere eux
 * une ligne que personne n'assumait et qu'il fallait retrouver et supprimer a
 * la main.
 *
 * La regle est maintenant : la FLOTTE ne contient que des boitiers dont
 * quelqu'un a decide. Tout le reste vit ici, et disparait au redemarrage —
 * ce qui est correct, puisque rien de ce qui est ici n'a ete decide.
 *
 * Volontairement hors contexte tenant : un boitier non configure n'appartient
 * a aucune societe, et c'est justement ce qui reste a trancher.
 *
 * PLUSIEURS REPLICAS : avec Redis, la liste vit dans un hash partage. Le
 * processus qui recoit l'annonce (ingestion MQTT, sonde, enrolement HTTP)
 * n'est pas forcement celui qui sert `GET /jetsons/detected` ; en memoire,
 * chaque replica aurait montre sa propre liste. Toujours transitoire : le
 * hash expire, rien n'est ecrit en base.
 */
export interface DetectedDevice {
  readonly matricule: string;
  label: string | null;
  ip: string | null;
  /**
   * Adresse d'ou le SERVEUR a recu l'annonce — distincte de `ip`, celle que
   * l'appareil declare. Derriere un NAT, c'est elle que partagent le boitier
   * et le navigateur de l'admin d'usine (voir `same-network.ts`).
   */
  sourceIp?: string | null;
  /** `announce` (le boitier s'est presente) ou `probe` (le serveur l'a trouve). */
  source: string;
  sensors: string[];
  /**
   * Code d'appairage court (`XXXX-XXXX`) que l'appareil affiche et que
   * l'admin d'une usine saisit pour le reclamer. Emis a la premiere detection,
   * stable tant que l'appareil reste detecte.
   */
  pairingCode: string;
  readonly firstSeenAt: Date;
  lastSeenAt: Date;
}

/** Ce qu'on expose : les faits, plus la presence qu'on en deduit. */
export interface DetectedDeviceView extends DetectedDevice {
  online: boolean;
}

/**
 * Au-dela de ce silence, un detecte est oublie.
 *
 * Le garder indefiniment ferait grossir la memoire pour des appareils qui ne
 * reviendront pas ; l'oublier trop vite ferait disparaitre de l'ecran celui
 * qu'on s'appretait a adopter.
 */
const FORGET_AFTER_MS = 30 * 60 * 1000;

/**
 * Alphabet du code d'appairage : sans 0/O ni 1/I/L, qu'on confond en
 * recopiant une etiquette ou un ecran. 31 symboles sur 8 positions, soit
 * ~40 bits — hors de portee d'un essai exhaustif sous le throttle de `claim`.
 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

/** Forme canonique : majuscules, sans tiret ni espace. */
export const normalizePairingCode = (code: string): string =>
  code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const formatPairingCode = (raw: string): string => `${raw.slice(0, 4)}-${raw.slice(4)}`;

/** Hash Redis des detectes (le prefixe global du client s'y ajoute). */
const REDIS_KEY = 'detected:devices';

type Stored = Omit<DetectedDevice, 'firstSeenAt' | 'lastSeenAt'> & {
  firstSeenAt: string;
  lastSeenAt: string;
};
const revive = (raw: string): DetectedDevice => {
  const d = JSON.parse(raw) as Stored;
  return {
    ...d,
    firstSeenAt: new Date(d.firstSeenAt),
    lastSeenAt: new Date(d.lastSeenAt),
  };
};

@Injectable()
export class DetectedDevicesRegistry {
  private readonly logger = new Logger(DetectedDevicesRegistry.name);
  private readonly devices = new Map<string, DetectedDevice>();

  constructor(
    // Optionnel : sans Redis (ou en test), la liste reste en memoire.
    @Optional()
    @Inject(REDIS_CLIENT)
    private readonly redis: RedisClient = null,
  ) {}

  /**
   * Enregistre ou rafraichit la presence d'un boitier non configure.
   * @returns true si c'est une PREMIERE detection (utile pour ne notifier
   *          qu'une fois plutot qu'a chaque battement).
   */
  async remember(
    matricule: string,
    data: {
      label?: string | null;
      ip?: string | null;
      sourceIp?: string | null;
      source?: string;
      sensors?: string[];
    } = {},
  ): Promise<boolean> {
    const now = new Date();
    const existing = await this.read(matricule);

    if (existing) {
      // On n'ecrase pas un libelle deja connu avec un champ vide : un boitier
      // qui cesse de renvoyer son nom ne doit pas le perdre a l'ecran.
      if (data.label) existing.label = data.label;
      if (data.ip) existing.ip = data.ip;
      if (data.sourceIp) existing.sourceIp = data.sourceIp;
      if (data.source) existing.source = data.source;
      if (data.sensors?.length) existing.sensors = data.sensors;
      // Entree ecrite avant l'existence du code (Redis survit au deploiement).
      if (!existing.pairingCode) existing.pairingCode = await this.newPairingCode();
      existing.lastSeenAt = now;
      await this.write(existing);
      return false;
    }

    await this.write({
      matricule,
      label: data.label ?? null,
      ip: data.ip ?? null,
      sourceIp: data.sourceIp ?? null,
      source: data.source ?? 'announce',
      sensors: data.sensors ?? [],
      pairingCode: await this.newPairingCode(),
      firstSeenAt: now,
      lastSeenAt: now,
    });
    this.logger.log(
      `[DETECTE] Boitier non configure: ${matricule} (${data.ip ?? 'IP inconnue'})`,
    );
    return true;
  }

  async get(matricule: string): Promise<DetectedDeviceView | null> {
    const d = await this.read(matricule);
    return d ? this.decorate(d) : null;
  }

  /** Inventaire des non-configures, du plus recemment vu au plus ancien. */
  async list(): Promise<DetectedDeviceView[]> {
    const all = await this.readAll();
    const cutoff = Date.now() - FORGET_AFTER_MS;
    const stale = all.filter((d) => d.lastSeenAt.getTime() < cutoff);
    for (const d of stale) await this.forget(d.matricule);
    return all
      .filter((d) => d.lastSeenAt.getTime() >= cutoff)
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .map((d) => this.decorate(d));
  }

  /**
   * Retrouve un detecte par son code d'appairage. Tolere casse, tiret et
   * espaces : c'est un humain qui le recopie. Un detecte expire ne repond plus.
   */
  async findByCode(code: string): Promise<DetectedDeviceView | null> {
    const wanted = normalizePairingCode(code ?? '');
    if (wanted.length !== CODE_LENGTH) return null;
    const match = (await this.list()).find(
      (d) => d.pairingCode && normalizePairingCode(d.pairingCode) === wanted,
    );
    return match ?? null;
  }

  /** Appele a l'adoption : le boitier quitte le transitoire pour la flotte. */
  async forget(matricule: string): Promise<void> {
    this.devices.delete(matricule);
    if (!this.redis) return;
    try {
      await this.redis.hdel(REDIS_KEY, matricule);
    } catch (err) {
      this.redisDown(err);
    }
  }

  /**
   * Tire un code absent des detectes en cours. La liste est courte (quelques
   * appareils en attente) : la relire est moins couteux qu'un index de plus.
   */
  private async newPairingCode(): Promise<string> {
    const taken = new Set((await this.readAll()).map((d) => d.pairingCode));
    for (;;) {
      let raw = '';
      for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      const code = formatPairingCode(raw);
      if (!taken.has(code)) return code;
    }
  }

  // ---- stockage : Redis si configure, memoire sinon ou en panne ----------

  private async read(matricule: string): Promise<DetectedDevice | null> {
    if (this.redis) {
      try {
        const raw = await this.redis.hget(REDIS_KEY, matricule);
        return raw ? revive(raw) : null;
      } catch (err) {
        this.redisDown(err);
      }
    }
    return this.devices.get(matricule) ?? null;
  }

  private async readAll(): Promise<DetectedDevice[]> {
    if (this.redis) {
      try {
        return Object.values(await this.redis.hgetall(REDIS_KEY)).map(revive);
      } catch (err) {
        this.redisDown(err);
      }
    }
    return [...this.devices.values()];
  }

  private async write(d: DetectedDevice): Promise<void> {
    if (this.redis) {
      try {
        // TTL sur le hash entier, relance a chaque ecriture : le cache Redis
        // n'evince que des cles a TTL, et plus aucune annonce = plus rien a
        // montrer. Les entrees individuelles sont elaguees par `list()`.
        await this.redis
          .multi()
          .hset(REDIS_KEY, d.matricule, JSON.stringify(d))
          .pexpire(REDIS_KEY, FORGET_AFTER_MS)
          .exec();
        return;
      } catch (err) {
        this.redisDown(err);
      }
    }
    this.devices.set(d.matricule, d);
  }

  private redisDown(err: unknown) {
    this.logger.warn(`Detectes en memoire (Redis : ${(err as Error).message})`);
  }

  private decorate(d: DetectedDevice): DetectedDeviceView {
    return {
      ...d,
      online: Date.now() - d.lastSeenAt.getTime() < JETSON_OFFLINE_AFTER_MS,
    };
  }
}
