import { describe, expect, it } from 'vitest';
import { eventInstant, eventValue, toSensorEvent } from './event.mapper';

describe('event mapper', () => {
  it('lit rms pour le courant et anomaly_score pour la vibration', () => {
    expect(eventValue('CURRENT', { rms: 4.2 })).toBe(4.2);
    expect(eventValue('VIBRATION', { rms: 9, anomaly_score: 0.61 })).toBe(0.61);
    expect(eventValue('TOWER', { color: 'red' })).toBeNull();
  });

  it('date le releve a sa MESURE, pas a son ingestion', () => {
    const createdAt = '2026-09-29T12:00:00Z';
    expect(eventInstant({ timestamp: 1_790_000_000 }, createdAt)).toBe(1_790_000_000_000);
    expect(eventInstant({ timestamp: 1_790_000_000_123 }, createdAt)).toBe(1_790_000_000_123);
    expect(eventInstant({}, createdAt)).toBe(Date.parse(createdAt));
  });

  it('ne plante pas sur une charge absente ou non objet', () => {
    const event = toSensorEvent({ id: 'e', machineId: 'm', sensorType: 'CURRENT', data: null, createdAt: '2026-09-29T12:00:00Z' });
    expect(event.value).toBeNull();
    expect(event.data).toEqual({});
  });
});
