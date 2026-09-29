/** Periodes proposees par l'ecran Analytique. */
export type AnalyticsPeriod = 'today' | '7d' | '30d' | '90d' | 'custom';

export const PERIOD_LABELS: Readonly<Record<AnalyticsPeriod, string>> = {
  today: "Aujourd'hui",
  '7d': '7 jours',
  '30d': '30 jours',
  '90d': '90 jours',
  custom: 'Personnalisée',
};

const DAYS: Readonly<Record<'7d' | '30d' | '90d', number>> = { '7d': 7, '30d': 30, '90d': 90 };

const startOfDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());
const endOfDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);

/**
 * Bornes ISO d'une periode.
 *
 * Instants COMPLETS et non dates `YYYY-MM-DD` : `new Date('2026-09-29')` cote
 * serveur vaut minuit UTC, donc « aujourd'hui » perdrait les premieres heures
 * locales (UTC+1). Les bornes sont calculees en heure locale puis serialisees.
 *
 * Periode personnalisee : jours entiers, fin incluse. Une borne absente reste
 * ouverte (`null`).
 */
export const periodRange = (
  period: AnalyticsPeriod,
  custom: { readonly from: Date | null; readonly to: Date | null },
  now: Date = new Date(),
): { from: string | null; to: string | null } => {
  if (period === 'today') return { from: startOfDay(now).toISOString(), to: null };
  if (period === 'custom') {
    return {
      from: custom.from ? startOfDay(custom.from).toISOString() : null,
      to: custom.to ? endOfDay(custom.to).toISOString() : null,
    };
  }
  return { from: new Date(now.getTime() - DAYS[period] * 86_400_000).toISOString(), to: null };
};
