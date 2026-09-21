import { Injectable } from '@nestjs/common';

/**
 * SOURCE DE VÉRITÉ UNIQUE de « qui parle encore ».
 *
 * Avant, quatre définitions coexistaient et se contredisaient :
 *   - présence Flotte : 75 s, calculée à la lecture ;
 *   - balayage boîtier : 75 s, toutes les 10 s ;
 *   - vivacité machine : seuil adaptatif, toutes les 2 s ;
 *   - colonne BOÎTIER du dashboard : 2 minutes, en dur dans le front.
 * D'où des écrans qui se contredisaient : machine OFF avec un boîtier affiché
 * « en ligne », ou l'inverse, pendant des dizaines de secondes.
 *
 * Tout passe désormais par ce registre. Le boîtier et sa machine basculent
 * dans le MÊME tick, parce qu'ils lisent la même horloge.
 *
 * SEUIL ADAPTATIF — un seuil fixe ne peut pas servir les deux cadences du
 * parc :
 *   - un boîtier simulé publie toutes les 2 s → 5 s le déclare éteint après
 *     2 battements manqués, ce qu'on veut ;
 *   - le vrai edge bat toutes les 30 s (firmware, qu'on ne touche pas) → ce
 *     même 5 s le déclarerait éteint en permanence.
 * On mesure donc la cadence de CHAQUE boîtier et on tolère 2,5 intervalles.
 * Le seuil se règle sur ce que l'appareil fait, au lieu de supposer une
 * cadence unique qui serait fausse pour l'un des deux.
 *
 * En MÉMOIRE : au redémarrage on ne connaît plus personne et on retombe sur le
 * seuil prudent. On ne déclare éteint que ce qu'on a vu vivre — jamais un faux
 * « éteint » sur un appareil dont on ignore tout.
 */

/** Plancher : en deçà, on soupçonnerait un appareil sain entre deux trames. */
export const LIVENESS_MIN_THRESHOLD_MS = 5_000;
/** Plafond : au-delà, « éteint » arriverait trop tard pour servir. */
export const LIVENESS_MAX_THRESHOLD_MS = 120_000;
/**
 * Tant qu'on n'a vu qu'UNE trame, la cadence est inconnue : on reste large
 * plutôt que de risquer un faux positif sur un appareil lent (le vrai edge et
 * ses 30 s tombent dans ce cas au premier battement).
 */
export const LIVENESS_UNKNOWN_CADENCE_MS = 75_000;
/** Au-delà, ce n'est pas une cadence : c'est un retour après absence. */
const MAX_PLAUSIBLE_INTERVAL_MS = 60_000;
/** Battements manqués tolérés avant de conclure. */
const MISSED_INTERVALS = 2.5;

/**
 * ═══ CADENCE → DÉLAI DE CONFIRMATION RUNNING↔IDLE ═══
 *
 * Même raisonnement que `thresholdFor`, appliqué à une autre question. Là-bas
 * on demande « combien de silence avant de conclure que le boîtier est mort » ;
 * ici « combien de temps avant de conclure que le régime a changé ». Les deux
 * se mesurent en TRAMES, pas en secondes : trente secondes valent une trame
 * pour l'edge réel et quinze pour un simulateur à 2 s.
 *
 * Trois trames concordantes suffisent à écarter une trame isolée, qui est le
 * bruit qu'on cherche à rejeter. Le plancher garde l'affichage crédible ; le
 * plafond conserve exactement l'ancien comportement pour l'edge à 30 s.
 */
const DWELL_FRAMES = 3;
/** Plancher : en deçà, une seule trame aberrante suffirait à faire basculer. */
export const AVAILABILITY_DWELL_MIN_MS = 6_000;
/** Plafond : l'ancienne valeur unique, conservée pour l'edge réel à 30 s. */
export const AVAILABILITY_DWELL_MAX_MS = 30_000;

interface Tracked {
  lastAt: number;
  /** Moyenne lissée des intervalles observés. Null tant qu'on n'en a aucun. */
  intervalMs: number | null;
  /** Machine surveillée au moment de la dernière trame, si le boîtier est lié. */
  machineId: string | null;
  /** Déjà basculé hors ligne : évite de réécrire le même état à chaque tour. */
  declaredOffline: boolean;
}

@Injectable()
export class LivenessRegistry {
  private readonly devices = new Map<string, Tracked>();

  /**
   * Une trame est arrivée de ce boîtier — heartbeat OU lecture capteur.
   *
   * Les deux comptent : un appareil qui publie du courant est vivant, même si
   * son heartbeat suivant n'est pas encore dû.
   */
  touch(jetsonId: string, machineId: string | null, now: number = Date.now()): void {
    const tracked = this.devices.get(jetsonId);
    if (!tracked) {
      this.devices.set(jetsonId, {
        lastAt: now,
        intervalMs: null,
        machineId,
        declaredOffline: false,
      });
      return;
    }

    const gap = now - tracked.lastAt;
    // Moyenne mobile : une trame en retard ne doit pas faire bondir le seuil,
    // ni une trame en avance l'effondrer.
    if (gap > 0 && gap < MAX_PLAUSIBLE_INTERVAL_MS) {
      tracked.intervalMs =
        tracked.intervalMs === null ? gap : tracked.intervalMs * 0.7 + gap * 0.3;
    }
    tracked.lastAt = now;
    if (machineId !== null) tracked.machineId = machineId;
    tracked.declaredOffline = false;
  }

  /** Silence toléré pour ce boîtier, en millisecondes. */
  thresholdFor(jetsonId: string): number {
    const tracked = this.devices.get(jetsonId);
    if (!tracked || tracked.intervalMs === null) return LIVENESS_UNKNOWN_CADENCE_MS;
    return Math.min(
      LIVENESS_MAX_THRESHOLD_MS,
      Math.max(LIVENESS_MIN_THRESHOLD_MS, Math.round(tracked.intervalMs * MISSED_INTERVALS)),
    );
  }

  /**
   * Délai de confirmation RUNNING↔IDLE pour la MACHINE donnée, en ms.
   *
   * Recherche par machine et non par boîtier : l'appelant — la passerelle MQTT
   * et le veilleur — raisonne en machines, et c'est le boîtier qui est un
   * détail d'implémentation. Balayage linéaire assumé, comme `anyFaulted` : la
   * carte tient le parc d'un site, et cela évite un second index à tenir
   * cohérent lors d'une réaffectation.
   *
   * Cadence inconnue — jamais vu, non lié, ou une seule trame — : on rend
   * l'ancienne valeur unique. Ne rien savoir n'autorise pas à être plus vif.
   */
  availabilityDwellFor(
    machineId: string,
    fallbackMs: number = AVAILABILITY_DWELL_MAX_MS,
  ): number {
    for (const tracked of this.devices.values()) {
      if (tracked.machineId !== machineId || tracked.intervalMs === null) continue;
      return Math.min(
        AVAILABILITY_DWELL_MAX_MS,
        Math.max(AVAILABILITY_DWELL_MIN_MS, Math.round(tracked.intervalMs * DWELL_FRAMES)),
      );
    }
    return fallbackMs;
  }

  /**
   * Boîtiers devenus silencieux depuis le passage précédent.
   *
   * Chacun n'est renvoyé QU'UNE FOIS par extinction : basculer hors ligne est
   * un changement d'état, pas un état à réaffirmer toutes les deux secondes.
   */
  takeNewlyOffline(
    now: number = Date.now(),
  ): { jetsonId: string; machineId: string | null; silentForMs: number }[] {
    const out: { jetsonId: string; machineId: string | null; silentForMs: number }[] = [];
    for (const [jetsonId, tracked] of this.devices) {
      if (tracked.declaredOffline) continue;
      const silentForMs = now - tracked.lastAt;
      if (silentForMs > this.thresholdFor(jetsonId)) {
        tracked.declaredOffline = true;
        out.push({ jetsonId, machineId: tracked.machineId, silentForMs });
      }
    }
    return out;
  }

  forget(jetsonId: string): void {
    this.devices.delete(jetsonId);
  }
}
