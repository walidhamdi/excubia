import type { EventDto } from './event.dto';
import type { SensorEvent } from './event.model';

/** Champ portant la valeur principale, par type de capteur. */
const VALUE_KEYS: Readonly<Record<string, readonly string[]>> = {
  CURRENT: ['rms', 'value'],
  VIBRATION: ['anomaly_score', 'rms', 'value'],
};
const DEFAULT_VALUE_KEYS = ['value', 'rms', 'score', 'anomaly_score'];

const asRecord = (data: unknown): Readonly<Record<string, unknown>> =>
  data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};

export const eventValue = (sensorType: string, data: unknown): number | null => {
  const record = asRecord(data);
  for (const key of VALUE_KEYS[sensorType] ?? DEFAULT_VALUE_KEYS) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
};

/** Instant de mesure : `data.timestamp` (s ou ms epoch, ou ISO), sinon `createdAt`. */
export const eventInstant = (data: unknown, createdAt: string): number => {
  const raw = asRecord(data)['timestamp'];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.parse(createdAt);
};

export const toSensorEvent = (dto: EventDto): SensorEvent => ({
  id: dto.id,
  machineId: dto.machineId,
  machineName: dto.machine?.name ?? null,
  sensorType: dto.sensorType,
  value: eventValue(dto.sensorType, dto.data),
  state: dto.state ?? null,
  priority: dto.priority ?? null,
  imageUrl: dto.imageUrl ?? null,
  at: eventInstant(dto.data, dto.createdAt),
  data: asRecord(dto.data),
});
