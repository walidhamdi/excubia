import { describe, expect, it } from 'vitest';
import type { MlAccuracyDto } from './ml.dto';
import { calibrationTone, formatRate, toMlHealth } from './ml.mapper';

const version = (modelVersion: string | null, scoredWindows: number, alertRate: number | null) => ({
  modelVersion,
  scoredWindows,
  alerts: 0,
  alertRate,
  threshold: 0.5,
  machines: 1,
  firstWindow: null,
  lastWindow: null,
  scoreDistribution: { p50: null, p90: null, p99: null, min: null, max: null, buckets: [] },
});

const dto = (overrides: Partial<MlAccuracyDto> = {}): MlAccuracyDto => ({
  enabled: true,
  mode: 'shadow',
  window: { from: '', to: '' },
  model: {
    version: 'v2',
    algorithm: null,
    sensor: null,
    threshold: 0.5,
    alertQuantile: 0.99,
    expectedAlertRate: 0.01,
    trainedOn: 'synthetic',
    provenanceWarning: null,
    measuredDetection: { bearing: '0/17 fenêtres' },
    nTrainWindows: null,
    nEvalWindows: null,
  },
  sidecarReachable: true,
  coverage: {
    totalWindows: 10,
    scoredWindows: 8,
    bootstrapWindows: 0,
    unscoredWindows: 2,
    scoredRate: 0.8,
    byMode: [],
  },
  versions: [version('v1', 5, 0.3), version('v2', 50, 0.015)],
  alertRateByDay: [],
  episodes: {
    labelledEpisodes: 0,
    pendingEpisodes: 0,
    rule: {
      labelled: 0,
      realFaults: 0,
      detectedByModel: 0,
      recall: null,
      medianLeadTimeMin: null,
      falseAlarms: 0,
      falseAlarmsAlsoFlagged: 0,
    },
    model: { labelled: 0, realFaults: 0, falseAlarms: 0, precision: null },
    notComputable: ['precision', 'accuracy'],
    caveat: '…',
  },
  ...overrides,
});

describe('ml mapper', () => {
  it('retient la version la plus volumineuse et juge la calibration contre le budget', () => {
    const health = toMlHealth(dto());
    expect(health.main?.modelVersion).toBe('v2');
    expect(health.calibration).toMatchObject({
      rate: 0.015,
      tone: 'success',
      hint: 'cible 1,0 % · v2',
    });
    expect(health.model?.measuredDetection).toEqual([{ name: 'bearing', result: '0/17 fenêtres' }]);
  });

  it("n'affiche jamais 0 % quand le scoring est eteint ou vide", () => {
    expect(toMlHealth(dto({ enabled: false })).calibration).toMatchObject({
      rate: null,
      hint: 'scoring ML désactivé',
    });
    expect(toMlHealth(dto({ versions: [] })).calibration).toMatchObject({
      rate: null,
      hint: 'aucune fenêtre scorée',
    });
  });

  it('reste neutre sans budget de reference', () => {
    expect(calibrationTone(0.5, null)).toBe('neutral');
    expect(calibrationTone(0.03, 0.01)).toBe('warn');
    expect(calibrationTone(0.06, 0.01)).toBe('danger');
  });

  it('formate un taux en francais, tiret si inconnu', () => {
    expect(formatRate(0.0124)).toBe('1,24 %');
    expect(formatRate(null)).toBe('—');
  });
});
