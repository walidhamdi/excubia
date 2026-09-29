import type { AnalyticsKpis } from '@domain/analytics/analytics.model';
import { sensorLabel } from '@domain/events/event.model';
import type { CsvSheet } from '@shared/export/csv-export';
import type { PdfSection } from '@shared/export/pdf-export';
import { formatDuration } from '@shared/pipes/duration.pipe';
import { present } from '@shared/labels';

/**
 * Perimetre d'un export. Un rapport circule hors de l'application : sans la
 * societe et la periode, impossible de savoir ce qu'il couvre.
 */
export interface ExportContext {
  readonly companyName: string;
  readonly periodLabel: string;
  /** Filtres actifs, deja libelles : `{ label: 'Zone', value: 'Atelier A' }`. */
  readonly filters: readonly { readonly label: string; readonly value: string }[];
}

export interface ExportCharts {
  readonly alertsByDay?: string | null;
  readonly downtimeByDay?: string | null;
  readonly alertsByType?: string | null;
}

const minutes = (value: number): string => formatDuration(value * 60);
const decimal = (value: number): string => String(value).replace('.', ',');

/** Objectifs repris des exports React ; affiches, jamais caches dans un calcul. */
const kpiRows = (k: AnalyticsKpis): (readonly string[])[] => {
  const s = k.summary;
  const resolution =
    s.totalRepairOrders > 0 ? Math.round((s.resolvedRepairOrders / s.totalRepairOrders) * 100) : 0;
  return [
    [
      "Temps d'arrêt total",
      minutes(s.downtimeMinutes),
      '< 8 h',
      s.downtimeMinutes < 480 ? 'OK' : 'Dépassé',
    ],
    ['MTTR moyen', minutes(s.mttrMinutes), '< 30 min', s.mttrMinutes < 30 ? 'OK' : 'À améliorer'],
    ['MTBF moyen', `${decimal(s.mtbfDays)} j`, '> 3 j', s.mtbfDays > 3 ? 'OK' : 'Trop fréquent'],
    ['Alertes', String(s.totalAlerts), '—', '—'],
    ['Ordres créés', String(s.totalRepairOrders), '—', '—'],
    [
      'Ordres ouverts',
      String(s.openRepairOrders),
      '0',
      s.openRepairOrders === 0 ? 'OK' : 'En attente',
    ],
    ['Ordres résolus', String(s.resolvedRepairOrders), '—', '—'],
    [
      'Incohérences',
      String(s.inconsistencies),
      '0',
      s.inconsistencies === 0 ? 'OK' : 'À investiguer',
    ],
    ['Taux de résolution', `${resolution} %`, '> 95 %', resolution > 95 ? 'OK' : '—'],
  ];
};

const MACHINE_COLUMNS = ['Machine', 'Zone', 'Marque', 'Ordres', "Temps d'arrêt", 'MTTR', 'Statut'];
const TECH_COLUMNS = [
  'Technicien',
  'Zone',
  'Ordres',
  'Résolus',
  'MTTR',
  'Réussite',
  'Incohérences',
];

export const buildPdfSections = (
  k: AnalyticsKpis,
  ctx: ExportContext,
  charts: ExportCharts = {},
): PdfSection[] => [
  {
    lines: [
      `Société : ${ctx.companyName}`,
      `Période : ${ctx.periodLabel}`,
      ...ctx.filters.map((f) => `${f.label} : ${f.value}`),
    ],
  },
  {
    title: 'Indicateurs clés',
    columns: ['Indicateur', 'Valeur', 'Objectif', 'Statut'],
    rows: kpiRows(k),
  },
  ...(charts.alertsByDay ? [{ title: 'Alertes par jour', image: charts.alertsByDay }] : []),
  ...(charts.downtimeByDay
    ? [{ title: "Temps d'arrêt par jour", image: charts.downtimeByDay }]
    : []),
  ...(charts.alertsByType
    ? [{ title: 'Alertes par type de capteur', image: charts.alertsByType }]
    : []),
  {
    title: 'Alertes par jour — détail',
    columns: ['Jour', 'Alertes'],
    rows: k.alertsByDay.map((d) => [d.day, d.count]),
  },
  {
    title: "Temps d'arrêt par jour — détail",
    columns: ['Jour', "Temps d'arrêt"],
    rows: k.downtimeByDay.map((d) => [d.day, minutes(d.minutes)]),
  },
  {
    title: 'Répartition par capteur',
    columns: ['Capteur', 'Alertes', 'Part'],
    rows: k.alertsByType.map((t) => [sensorLabel(t.sensorType), t.count, `${t.share} %`]),
  },
  {
    title: 'Performance par machine',
    columns: MACHINE_COLUMNS,
    rows: k.machines.map((m) => [
      m.machineName,
      m.zone ?? '—',
      m.brand || '—',
      m.repairOrders,
      minutes(m.downtimeMinutes),
      minutes(m.mttrMinutes),
      present('machine', m.status).label,
    ]),
  },
  {
    title: 'Performance par technicien',
    columns: TECH_COLUMNS,
    rows: k.technicians.map((t) => [
      t.userName,
      t.zone ?? '—',
      t.repairOrders,
      t.resolved,
      minutes(t.mttrMinutes),
      `${t.successRate} %`,
      t.inconsistencies,
    ]),
  },
];

/** Tableur : valeurs BRUTES (minutes, pourcentages) pour rester calculables. */
export const buildCsvSheets = (
  k: AnalyticsKpis,
  ctx: ExportContext,
  generatedAt: Date = new Date(),
): CsvSheet[] => [
  {
    name: 'Périmètre',
    columns: ['Champ', 'Valeur'],
    rows: [
      ['Société', ctx.companyName],
      ['Période', ctx.periodLabel],
      ['Généré le', generatedAt.toLocaleString('fr-FR')],
      ...ctx.filters.map((f) => [f.label, f.value]),
    ],
  },
  {
    name: 'Indicateurs',
    columns: ['Indicateur', 'Valeur', 'Objectif', 'Statut'],
    rows: kpiRows(k),
  },
  {
    name: 'Machines',
    columns: ['Machine', 'Zone', 'Marque', 'Ordres', "Temps d'arrêt (min)", 'MTTR (min)', 'Statut'],
    rows: k.machines.map((m) => [
      m.machineName,
      m.zone,
      m.brand,
      m.repairOrders,
      m.downtimeMinutes,
      m.mttrMinutes,
      present('machine', m.status).label,
    ]),
  },
  {
    name: 'Techniciens',
    columns: [
      'Technicien',
      'Zone',
      'Ordres',
      'Résolus',
      'MTTR (min)',
      'Réussite (%)',
      'Incohérences',
    ],
    rows: k.technicians.map((t) => [
      t.userName,
      t.zone,
      t.repairOrders,
      t.resolved,
      t.mttrMinutes,
      t.successRate,
      t.inconsistencies,
    ]),
  },
  {
    name: 'Alertes par jour',
    columns: ['Jour', 'Alertes'],
    rows: k.alertsByDay.map((d) => [d.day, d.count]),
  },
  {
    name: "Temps d'arrêt par jour",
    columns: ['Jour', "Temps d'arrêt (min)"],
    rows: k.downtimeByDay.map((d) => [d.day, d.minutes]),
  },
  {
    name: 'Par capteur',
    columns: ['Capteur', 'Alertes', 'Part (%)'],
    rows: k.alertsByType.map((t) => [sensorLabel(t.sensorType), t.count, t.share]),
  },
];
