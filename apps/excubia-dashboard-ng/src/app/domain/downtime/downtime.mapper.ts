import type { CurrentStateDto, DowntimeSummaryDto, StateSpanDto } from './downtime.dto';
import {
  CATEGORY_ORDER,
  UNOBSERVED,
  type BreakdownSegment,
  type CurrentState,
  type DowntimeSummary,
  type DowntimeWindow,
  type StateSpan,
  type TimelineSegment,
} from './downtime.model';

const HOUR_MS = 3_600_000;

export const toDowntimeSummary = (dto: DowntimeSummaryDto): DowntimeSummary => {
  const sec = (category: string) => dto.byCategory.find((c) => c.category === category)?.sec ?? 0;
  const measuredSec = Math.max(0, dto.observedSec - sec('TELEMETRY_LOSS'));
  const runningSec = sec('RUNNING');
  return {
    periodSec: dto.periodSec,
    observedSec: dto.observedSec,
    unobservedSec: dto.unobservedSec,
    measuredSec,
    runningSec,
    stoppedSec: Math.max(0, measuredSec - runningSec),
    byCategory: dto.byCategory,
    byReason: dto.byReason,
    availabilityObserved: dto.availabilityObserved,
    availabilityWallClock: dto.availabilityWallClock,
  };
};

export const toStateSpan = (dto: StateSpanDto): StateSpan => ({
  id: dto.id,
  category: dto.category,
  startedAt: Date.parse(dto.startedAt),
  endedAt: dto.endedAt ? Date.parse(dto.endedAt) : null,
  reasonSource: dto.reasonSource,
  reasonCode: dto.reasonCode,
  closedByRecovery: dto.closedByRecovery ?? false,
});

export const toCurrentState = (dto: CurrentStateDto, receivedAt: number): CurrentState => ({
  category: dto.span?.category ?? null,
  sinceSec: dto.span ? dto.sinceSec : null,
  receivedAt,
});

/**
 * Fenetre d'analyse de `hours` heures.
 *
 * LA BORNE HAUTE N'EST PAS « MAINTENANT ». Les periodes sont datees par
 * l'horloge du CAPTEUR ; une telemetrie rejouee peut depasser l'horloge
 * locale, et le serveur tronque tout ce qui passe `to`. On l'ancre donc sur
 * la fin de la periode la plus recemment ouverte (`probe`), si elle est plus
 * tardive que maintenant.
 */
export const resolveWindow = (
  hours: number,
  probe: StateSpan | null,
  now: number,
): DowntimeWindow => {
  const latest = probe ? (probe.endedAt ?? now) : 0;
  const to = Math.max(now, latest);
  return { from: to - hours * HOUR_MS, to };
};

/** Fenetre large de la SONDE : le passe demande, et un an d'avance pour les releves en avance. */
export const probeWindow = (hours: number, now: number): DowntimeWindow => ({
  from: now - hours * HOUR_MS,
  to: now + 365 * 24 * HOUR_MS,
});

/** Segments de la barre de repartition, non observe compris — sans lui, la barre mentirait sur 100 %. */
export const toBreakdown = (summary: DowntimeSummary): BreakdownSegment[] => {
  const period = summary.periodSec;
  const pct = (sec: number) => (period > 0 ? (sec / period) * 100 : 0);
  const rank = (category: string) => {
    const index = CATEGORY_ORDER.indexOf(category);
    return index === -1 ? CATEGORY_ORDER.length : index;
  };
  const segments: BreakdownSegment[] = [...summary.byCategory]
    .filter((c) => c.sec > 0)
    .sort((a, b) => rank(a.category) - rank(b.category))
    .map((c) => ({ key: c.category, sec: c.sec, pct: pct(c.sec), spans: c.spans }));
  if (summary.unobservedSec > 0) {
    segments.push({
      key: UNOBSERVED,
      sec: summary.unobservedSec,
      pct: pct(summary.unobservedSec),
      spans: null,
    });
  }
  return segments;
};

/** Periodes posees sur la bande de temps, tronquees a la fenetre. */
export const toTimelineSegments = (
  spans: readonly StateSpan[],
  window: DowntimeWindow,
  now: number,
): TimelineSegment[] => {
  const total = window.to - window.from;
  if (total <= 0) return [];
  const segments: TimelineSegment[] = [];
  for (const span of spans) {
    const start = Math.max(span.startedAt, window.from);
    const end = Math.min(span.endedAt ?? now, window.to);
    if (end <= start) continue;
    segments.push({
      id: span.id,
      category: span.category,
      leftPct: ((start - window.from) / total) * 100,
      // Largeur minimale : une periode de quelques secondes sur 30 jours reste visible.
      widthPct: Math.max(((end - start) / total) * 100, 0.25),
      durationSec: Math.round((end - start) / 1000),
      closedByRecovery: span.closedByRecovery,
    });
  }
  return segments;
};
