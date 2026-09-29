/**
 * Releve capteur, aplati pour l'affichage.
 *
 * `at` est l'instant de MESURE (`data.timestamp`), pas d'ingestion
 * (`createdAt`) : des donnees rejouees ont toutes le meme `createdAt`, ce qui
 * ecraserait les courbes et les durees en un seul point.
 */
export interface SensorEvent {
  readonly id: string;
  readonly machineId: string;
  readonly machineName: string | null;
  readonly sensorType: string;
  /** Valeur principale du releve, si le type en a une (courant, vibration…). */
  readonly value: number | null;
  readonly state: string | null;
  readonly priority: string | null;
  readonly imageUrl: string | null;
  /** ms epoch. */
  readonly at: number;
  /** Charge brute, pour les vues de detail. */
  readonly data: Readonly<Record<string, unknown>>;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
}

/** Libelles des types de capteurs les plus courants. */
export const SENSOR_LABELS: Readonly<Record<string, string>> = {
  CURRENT: 'Courant',
  VIBRATION: 'Vibration',
  TOWER: 'Colonne lumineuse',
  VISION: 'Vision',
  FUSION: 'Fusion',
  ML_CURRENT: 'ML courant',
  MACHINE_STATE: 'État machine',
  FORCE: 'Force',
  PRESSURE: 'Pression',
  SOUND: 'Son',
  SPEED: 'Vitesse',
  TEMPERATURE: 'Température',
  HUMIDITY: 'Humidité',
};

export const sensorLabel = (type: string): string => SENSOR_LABELS[type] ?? type;
