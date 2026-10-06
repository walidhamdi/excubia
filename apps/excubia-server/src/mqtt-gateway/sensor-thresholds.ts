/**
 * Seuils capteurs — SOURCE DE VÉRITÉ Excubia (1 des 2 emplacements).
 *
 * ⚠️ GARDER SYNCHRONISÉ, à l'identique, avec la copie du simulateur :
 *      apps/jetson-simulator/api/src/contract/sensor-thresholds.ts
 * Les deux projets sont autonomes (aucun package partagé) ; ces valeurs DOIVENT
 * rester égales des deux côtés — l'indicateur du simulateur ne vaut que s'il
 * prédit exactement le comportement réel d'Excubia.
 *
 * Bandes (table produit) :
 *   current    rms (A)         <5 RUNNING · 5–<9 PEAK · ≥9 OVERCURRENT → ticket CRITICAL
 *   vibration  anomaly_score   ≤0.5 NORMAL · >0.5–≤0.8 WARNING · >0.8 ANOMALY → ticket HIGH
 *   tower      valeur 0–100    ≤33 vert · 34–66 orange · >66 rouge → ticket HIGH
 *                              (coupe numérique appliquée CÔTÉ SIMULATEUR : sur le
 *                               fil la tour est booléenne red/orange/green.)
 *   vision     code OCR        toute publication → ERROR → ticket CRITICAL
 *   temperature / pressure     aucune alerte, jamais.
 */
export const SENSOR_THRESHOLDS = {
  current: { runningBelow: 5, peakBelow: 9 },
  vibration: { warningAbove: 0.5, anomalyAbove: 0.8 },
  tower: { greenMax: 33, orangeMax: 66 },
} as const;

export type CurrentState = 'OFF' | 'STANDBY' | 'RUNNING' | 'PEAK' | 'OVERCURRENT';

/** <5 RUNNING · 5–<9 PEAK · ≥9 OVERCURRENT (OFF/STANDBY = sous-bandes normales Excubia). */
export function classifyCurrent(rms: number): CurrentState {
  if (rms < 0.1) return 'OFF';
  if (rms < 0.8) return 'STANDBY';
  if (rms < SENSOR_THRESHOLDS.current.runningBelow) return 'RUNNING';
  if (rms < SENSOR_THRESHOLDS.current.peakBelow) return 'PEAK';
  return 'OVERCURRENT';
}

/**
 * Capteur de courant BLOQUE — regle physique, PAS le modele (EXCUBIA-25).
 *
 * Un capteur fige a 3,5 A tombe au milieu de la bande RUNNING : `classifyCurrent`
 * dit RUNNING, la sonde de vie voit un appareil qui publie, et l'Isolation
 * Forest le classe au 89e-91e percentile (0/50 episodes). Seul l'effondrement de
 * la variance le trahit.
 *
 * Jugee sur la fenetre de 60 s / pas 10 s de `ml/window-features` (ecart-type
 * ddof = 1), la meme que celle de l'entrainement. Mesure (rapport v3) : 0
 * declenchement sur 1 050 146 fenetres saines, 50/50 episodes bloques detectes.
 * `mean > 1.0` ecarte l'arret et la veille, naturellement plats.
 *
 * Hors de `SENSOR_THRESHOLDS` : ces deux valeurs n'ont pas de copie cote
 * simulateur, l'obligation de synchronisation ne s'y applique pas.
 */
export const STUCK_CURRENT_MEAN_ABOVE = 1.0;
export const STUCK_CURRENT_STD_BELOW = 0.1;

export function isStuckCurrent(window: { mean: number; std: number }): boolean {
  return window.mean > STUCK_CURRENT_MEAN_ABOVE && window.std < STUCK_CURRENT_STD_BELOW;
}

export type VibrationState = 'NORMAL' | 'WARNING' | 'ANOMALY';

/** ≤0.5 NORMAL · >0.5–≤0.8 WARNING · >0.8 ANOMALY. */
export function classifyVibration(score: number): VibrationState {
  if (score > SENSOR_THRESHOLDS.vibration.anomalyAbove) return 'ANOMALY';
  if (score > SENSOR_THRESHOLDS.vibration.warningAbove) return 'WARNING';
  return 'NORMAL';
}

/**
 * Les seuils d'une metrique, sous une forme affichable.
 *
 * POURQUOI CETTE FONCTION EXISTE. Le technicien lisait « OVERCURRENT » sans
 * savoir a partir de quelle valeur le systeme considere qu'il y a
 * surintensite. Juger une mesure sans connaitre le seuil, c'est juger de
 * memoire — et une etiquette posee de memoire vaut moins qu'un champ vide,
 * parce qu'elle a l'air d'une donnee.
 *
 * DERIVE de `SENSOR_THRESHOLDS`, jamais duplique : les valeurs restent a un
 * seul endroit, celui qui sert aussi a classer.
 */
export const thresholdsFor = (
  metric: string,
): { normalBelow: number; alertAtOrAbove: number; unit: string } | null => {
  switch (metric?.toUpperCase()) {
    case 'CURRENT':
      return {
        normalBelow: SENSOR_THRESHOLDS.current.runningBelow,
        alertAtOrAbove: SENSOR_THRESHOLDS.current.peakBelow,
        unit: 'A',
      };
    case 'VIBRATION':
      return {
        normalBelow: SENSOR_THRESHOLDS.vibration.warningAbove,
        alertAtOrAbove: SENSOR_THRESHOLDS.vibration.anomalyAbove,
        unit: '',
      };
    case 'TOWER':
      return {
        normalBelow: SENSOR_THRESHOLDS.tower.greenMax,
        alertAtOrAbove: SENSOR_THRESHOLDS.tower.orangeMax,
        unit: '',
      };
    default:
      // Metrique sans seuil declare : on ne fabrique pas de valeur.
      return null;
  }
};
