/**
 * Seuils capteurs — SOURCE DE VÉRITÉ simulateur (2 des 2 emplacements).
 *
 * ⚠️ GARDER SYNCHRONISÉ, à l'identique (valeurs), avec Excubia :
 *      apps/excubia-server/src/mqtt-gateway/sensor-thresholds.ts
 * Aucun package partagé (les deux projets sont autonomes). L'indicateur
 * non-technique du simulateur ne vaut que s'il prédit EXACTEMENT le
 * comportement réel d'Excubia — d'où la duplication contrôlée de ces valeurs.
 */
export const SENSOR_THRESHOLDS = {
  current: { runningBelow: 5, peakBelow: 9 },
  vibration: { warningAbove: 0.5, anomalyAbove: 0.8 },
  tower: { greenMax: 33, orangeMax: 66 },
} as const;

export type BandLevel = 'safe' | 'intermediate' | 'trigger';
export type TicketPriority = 'CRITICAL' | 'HIGH';

export interface Band {
  level: BandLevel;
  color: 'green' | 'amber' | 'red';
  range: string; // libellé de plage pour la légende (ex "≥ 9 A")
  label: string; // langage clair, sans jargon
  ticket: TicketPriority | null; // ticket créé par Excubia dans cette bande
}

export interface SensorSpec {
  emits: string;
  unit: string | null;
  bands: Band[]; // vide pour vision / never
  always?: Band; // vision : toute valeur
  never?: boolean; // temperature / pressure
  alarmExample?: number; // valeur "déclenche" pré-remplie
  healthyExample?: number; // baseline saine
}

const t = SENSOR_THRESHOLDS;

export const SENSOR_BAND_SPEC: Record<string, SensorSpec> = {
  current: {
    emits: 'rms', unit: 'A', alarmExample: 14, healthyExample: 3,
    bands: [
      { level: 'safe', color: 'green', range: `< ${t.current.runningBelow} A`, ticket: null,
        label: 'Valeur normale — la machine tourne, aucune alerte.' },
      { level: 'intermediate', color: 'amber', range: `${t.current.runningBelow}–${t.current.peakBelow} A`, ticket: null,
        label: 'Pic de courant — un événement est enregistré, mais aucun ticket.' },
      { level: 'trigger', color: 'red', range: `≥ ${t.current.peakBelow} A`, ticket: 'CRITICAL',
        label: 'Surintensité — la machine passera en ERREUR ; Excubia créera un ticket CRITICAL.' },
    ],
  },
  vibration: {
    emits: 'anomaly_score', unit: 'g', alarmExample: 0.95, healthyExample: 0.2,
    bands: [
      { level: 'safe', color: 'green', range: `≤ ${t.vibration.warningAbove}`, ticket: null,
        label: 'Vibration normale — aucune alerte.' },
      { level: 'intermediate', color: 'amber', range: `${t.vibration.warningAbove}–${t.vibration.anomalyAbove}`, ticket: null,
        label: 'Vibration élevée — un événement est enregistré, mais aucun ticket.' },
      { level: 'trigger', color: 'red', range: `> ${t.vibration.anomalyAbove}`, ticket: 'HIGH',
        label: 'Anomalie de vibration — Excubia créera un ticket HIGH.' },
    ],
  },
  tower: {
    emits: 'feu tricolore', unit: null, alarmExample: 90, healthyExample: 10,
    bands: [
      { level: 'safe', color: 'green', range: `≤ ${t.tower.greenMax} (vert)`, ticket: null,
        label: 'Feu vert — la machine tourne, aucune alerte.' },
      { level: 'intermediate', color: 'amber', range: `${t.tower.greenMax + 1}–${t.tower.orangeMax} (orange)`, ticket: null,
        label: 'Feu orange — machine au ralenti ; un événement est enregistré, mais aucun ticket.' },
      { level: 'trigger', color: 'red', range: `> ${t.tower.orangeMax} (rouge)`, ticket: 'HIGH',
        label: 'Feu rouge — la machine passera en ERREUR ; Excubia créera un ticket.' },
    ],
  },
  vision: {
    emits: 'code erreur OCR', unit: null, alarmExample: 101, healthyExample: 0, bands: [],
    always: { level: 'trigger', color: 'red', range: 'toute valeur', ticket: 'CRITICAL',
      label: 'Toute publication est un code erreur — machine en ERREUR ; ticket CRITICAL.' },
  },
  temperature: { emits: 'valeur brute', unit: '°C', never: true, bands: [] },
  pressure: { emits: 'valeur brute', unit: 'bar', never: true, bands: [] },
};

export const NEVER_BAND: Band = {
  level: 'safe', color: 'green', range: 'toute valeur', ticket: null,
  label: "Cette valeur ne déclenche jamais d'alerte.",
};

/** Classe une valeur dans sa bande — MIROIR EXACT des comparaisons d'Excubia. */
export function classifyBand(type: string, value: number): Band {
  const spec = SENSOR_BAND_SPEC[type];
  if (!spec || spec.never) return NEVER_BAND;
  if (spec.always) return spec.always;
  switch (type) {
    case 'current':
      if (value < t.current.runningBelow) return spec.bands[0];
      if (value < t.current.peakBelow) return spec.bands[1];
      return spec.bands[2];
    case 'vibration':
      if (value > t.vibration.anomalyAbove) return spec.bands[2];
      if (value > t.vibration.warningAbove) return spec.bands[1];
      return spec.bands[0];
    case 'tower':
      if (value <= t.tower.greenMax) return spec.bands[0];
      if (value <= t.tower.orangeMax) return spec.bands[1];
      return spec.bands[2];
    default:
      return spec.bands[0] ?? NEVER_BAND;
  }
}
