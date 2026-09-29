import type { SensorEvent } from '@domain/events/event.model';

/** Un point de courbe : instant de MESURE (ms epoch) et valeur principale. */
export interface SeriesPoint {
  readonly at: number;
  readonly value: number;
}

export type SeriesByType = Readonly<Record<string, readonly SeriesPoint[]>>;

/** Points gardes par capteur : quelques minutes d'historique, sans alourdir le graphique. */
export const SERIES_CAPACITY = 120;

/** Capteurs toujours proposes, meme sans donnee : ce sont ceux qu'on vient regarder. */
export const PRIMARY_SENSORS: readonly string[] = ['CURRENT', 'VIBRATION'];

/**
 * Fusionne deux suites de points, ordonnees par instant de mesure.
 *
 * L'historique (`/events`) et le temps reel se recouvrent : un releve recu
 * par le socket pendant le chargement est aussi dans la reponse. Le meme
 * instant n'est garde qu'une fois.
 */
export const mergeSeries = (
  existing: readonly SeriesPoint[],
  incoming: readonly SeriesPoint[],
  capacity = SERIES_CAPACITY,
): readonly SeriesPoint[] => {
  const byInstant = new Map<number, SeriesPoint>();
  for (const point of existing) byInstant.set(point.at, point);
  for (const point of incoming) byInstant.set(point.at, point);
  return [...byInstant.values()].sort((a, b) => a.at - b.at).slice(-capacity);
};

/** Releves -> points par capteur. Les releves sans valeur numerique (colonne lumineuse…) sont ignores. */
export const toSeriesByType = (events: readonly SensorEvent[]): Record<string, SeriesPoint[]> => {
  const result: Record<string, SeriesPoint[]> = {};
  for (const event of events) {
    if (event.value === null) continue;
    (result[event.sensorType] ??= []).push({ at: event.at, value: event.value });
  }
  return result;
};

/** Capteurs principaux d'abord, puis les autres par ordre alphabetique. */
export const orderSensorTypes = (types: Iterable<string>): string[] => {
  const others = [...new Set(types)].filter((type) => !PRIMARY_SENSORS.includes(type)).sort();
  return [...PRIMARY_SENSORS, ...others];
};
