import { Pipe, type PipeTransform } from '@angular/core';

/** Duree lisible a partir de SECONDES : "45 s", "12 min", "3 h 05", "2 j 4 h". */
export const formatDuration = (seconds: number | null | undefined): string => {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${String(m % 60).padStart(2, '0')}`;
  return `${Math.floor(h / 24)} j ${h % 24} h`;
};

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(seconds: number | null | undefined): string {
    return formatDuration(seconds);
  }
}

/** Idem, a partir de MINUTES (les KPI serveur sont en minutes). */
@Pipe({ name: 'minutes' })
export class MinutesPipe implements PipeTransform {
  transform(minutes: number | null | undefined): string {
    return formatDuration(minutes === null || minutes === undefined ? minutes : minutes * 60);
  }
}
