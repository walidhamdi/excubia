import { describe, expect, it } from 'vitest';
import {
  resolveWindow,
  toBreakdown,
  toCurrentState,
  toDowntimeSummary,
  toTimelineSegments,
} from './downtime.mapper';
import type { StateSpan } from './downtime.model';

const H = 3_600_000;
const span = (
  id: string,
  startedAt: number,
  endedAt: number | null,
  category = 'RUNNING',
): StateSpan => ({
  id,
  category,
  startedAt,
  endedAt,
  reasonSource: null,
  reasonCode: null,
  closedByRecovery: false,
});

describe('resolveWindow', () => {
  const now = 1_000 * H;

  it('ancre la fenetre sur maintenant sans releve en avance', () => {
    expect(resolveWindow(24, null, now)).toEqual({ from: now - 24 * H, to: now });
    expect(resolveWindow(24, span('a', now - 2 * H, now - H), now)).toEqual({
      from: now - 24 * H,
      to: now,
    });
  });

  it('ne tronque pas un releve qui depasse l horloge locale', () => {
    // Telemetrie rejouee : la derniere periode finit 3 h dans le futur.
    const window = resolveWindow(24, span('a', now, now + 3 * H), now);
    expect(window).toEqual({ from: now + 3 * H - 24 * H, to: now + 3 * H });
  });

  it('traite une periode en cours comme finissant maintenant', () => {
    expect(resolveWindow(1, span('a', now - H, null), now).to).toBe(now);
  });
});

describe('toDowntimeSummary / toBreakdown', () => {
  const summary = toDowntimeSummary({
    periodSec: 1000,
    observedSec: 800,
    unobservedSec: 200,
    byCategory: [
      { category: 'TELEMETRY_LOSS', sec: 100, spans: 1 },
      { category: 'IDLE', sec: 300, spans: 2 },
      { category: 'RUNNING', sec: 400, spans: 3 },
      { category: 'ERROR', sec: 0, spans: 1 },
    ],
    byReason: [],
    availabilityObserved: 400 / 700,
    availabilityWallClock: 0.4,
  });

  it('exclut la perte de telemetrie du temps mesure', () => {
    expect(summary.measuredSec).toBe(700);
    expect(summary.stoppedSec).toBe(300);
  });

  it('ordonne les categories, ecarte les vides et ajoute le non observe', () => {
    const segments = toBreakdown(summary);
    expect(segments.map((s) => s.key)).toEqual(['RUNNING', 'IDLE', 'TELEMETRY_LOSS', 'UNOBSERVED']);
    expect(segments.reduce((total, s) => total + s.pct, 0)).toBeCloseTo(100);
  });
});

describe('toTimelineSegments', () => {
  it('tronque aux bornes et ecarte ce qui est hors fenetre', () => {
    const window = { from: 0, to: 10 * H };
    const segments = toTimelineSegments(
      [span('before', -5 * H, -H), span('straddle', -H, 2 * H), span('open', 8 * H, null, 'ERROR')],
      window,
      9 * H,
    );
    expect(segments.map((s) => s.id)).toEqual(['straddle', 'open']);
    expect(segments[0]).toMatchObject({ leftPct: 0, widthPct: 20 });
    expect(segments[1]).toMatchObject({ leftPct: 80, widthPct: 10, durationSec: 3600 });
  });
});

describe('toCurrentState', () => {
  it('ne rapporte aucune duree sans periode ouverte', () => {
    expect(toCurrentState({ machineId: 'm', span: null, sinceSec: null }, 5)).toEqual({
      category: null,
      sinceSec: null,
      receivedAt: 5,
    });
  });
});
