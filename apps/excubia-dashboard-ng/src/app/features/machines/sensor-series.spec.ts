import { describe, expect, it } from 'vitest';
import type { SensorEvent } from '@domain/events/event.model';
import { mergeSeries, orderSensorTypes, toSeriesByType } from './sensor-series';

const reading = (sensorType: string, at: number, value: number | null): SensorEvent => ({
  id: `${sensorType}-${at}`,
  machineId: 'm',
  machineName: null,
  sensorType,
  value,
  state: null,
  priority: null,
  imageUrl: null,
  at,
  data: {},
});

describe('mergeSeries', () => {
  it('ordonne par instant de mesure et ne double pas un releve recu deux fois', () => {
    const merged = mergeSeries(
      [
        { at: 3, value: 30 },
        { at: 1, value: 10 },
      ],
      [
        { at: 3, value: 31 },
        { at: 2, value: 20 },
      ],
    );
    expect(merged).toEqual([
      { at: 1, value: 10 },
      { at: 2, value: 20 },
      { at: 3, value: 31 },
    ]);
  });

  it('ne garde que les points les plus recents', () => {
    const points = Array.from({ length: 5 }, (_, at) => ({ at, value: at }));
    expect(mergeSeries([], points, 2).map((p) => p.at)).toEqual([3, 4]);
  });
});

describe('toSeriesByType / orderSensorTypes', () => {
  it('ignore les releves sans valeur et range par capteur', () => {
    const series = toSeriesByType([
      reading('CURRENT', 1, 4.2),
      reading('TOWER', 1, null),
      reading('SOUND', 2, 60),
    ]);
    expect(Object.keys(series).sort()).toEqual(['CURRENT', 'SOUND']);
  });

  it('propose toujours courant et vibration en tete', () => {
    expect(orderSensorTypes(['TEMPERATURE', 'CURRENT', 'FORCE'])).toEqual([
      'CURRENT',
      'VIBRATION',
      'FORCE',
      'TEMPERATURE',
    ]);
  });
});
