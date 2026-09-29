import { Pipe, type PipeTransform } from '@angular/core';

const RTF = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

/** "il y a 3 minutes". Pur : ne se met pas a jour tout seul (pas de minuterie par ligne). */
export const formatRelative = (value: string | number | Date | null | undefined, now = Date.now()): string => {
  if (value === null || value === undefined) return '—';
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return '—';
  const seconds = Math.round((time - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return RTF.format(seconds, 'second');
  if (abs < 3600) return RTF.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return RTF.format(Math.round(seconds / 3600), 'hour');
  return RTF.format(Math.round(seconds / 86400), 'day');
};

@Pipe({ name: 'relativeTime' })
export class RelativeTimePipe implements PipeTransform {
  transform(value: string | number | Date | null | undefined): string {
    return formatRelative(value);
  }
}
