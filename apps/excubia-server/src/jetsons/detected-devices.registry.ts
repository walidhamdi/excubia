import { Injectable, Logger } from '@nestjs/common';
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
 */
export interface DetectedDevice {
  readonly matricule: string;
  label: string | null;
  ip: string | null;
  /** `announce` (le boitier s'est presente) ou `probe` (le serveur l'a trouve). */
  source: string;
  sensors: string[];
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

@Injectable()
export class DetectedDevicesRegistry {
  private readonly logger = new Logger(DetectedDevicesRegistry.name);
  private readonly devices = new Map<string, DetectedDevice>();

  /**
   * Enregistre ou rafraichit la presence d'un boitier non configure.
   * @returns true si c'est une PREMIERE detection (utile pour ne notifier
   *          qu'une fois plutot qu'a chaque battement).
   */
  remember(
    matricule: string,
    data: { label?: string | null; ip?: string | null; source?: string; sensors?: string[] } = {},
  ): boolean {
    const now = new Date();
    const existing = this.devices.get(matricule);

    if (existing) {
      // On n'ecrase pas un libelle deja connu avec un champ vide : un boitier
      // qui cesse de renvoyer son nom ne doit pas le perdre a l'ecran.
      if (data.label) existing.label = data.label;
      if (data.ip) existing.ip = data.ip;
      if (data.source) existing.source = data.source;
      if (data.sensors?.length) existing.sensors = data.sensors;
      existing.lastSeenAt = now;
      return false;
    }

    this.devices.set(matricule, {
      matricule,
      label: data.label ?? null,
      ip: data.ip ?? null,
      source: data.source ?? 'announce',
      sensors: data.sensors ?? [],
      firstSeenAt: now,
      lastSeenAt: now,
    });
    this.logger.log(`[DETECTE] Boitier non configure: ${matricule} (${data.ip ?? 'IP inconnue'})`);
    return true;
  }

  get(matricule: string): DetectedDeviceView | null {
    const d = this.devices.get(matricule);
    return d ? this.decorate(d) : null;
  }

  /** Inventaire des non-configures, du plus recemment vu au plus ancien. */
  list(): DetectedDeviceView[] {
    this.prune();
    return [...this.devices.values()]
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .map((d) => this.decorate(d));
  }

  /** Appele a l'adoption : le boitier quitte le transitoire pour la flotte. */
  forget(matricule: string): void {
    this.devices.delete(matricule);
  }

  private decorate(d: DetectedDevice): DetectedDeviceView {
    return { ...d, online: Date.now() - d.lastSeenAt.getTime() < JETSON_OFFLINE_AFTER_MS };
  }

  private prune(): void {
    const cutoff = Date.now() - FORGET_AFTER_MS;
    for (const [matricule, d] of this.devices) {
      if (d.lastSeenAt.getTime() < cutoff) this.devices.delete(matricule);
    }
  }
}
