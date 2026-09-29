import { describe, expect, it } from 'vitest';
import type { KpisDto } from './analytics.dto';
import {
  toAnalyticsKpis,
  toKpiParams,
  toRepairOrderDigest,
  toUserOptions,
} from './analytics.mapper';
import { periodRange } from './analytics-period';

const dto = (overrides: Partial<KpisDto> = {}): KpisDto => ({
  summary: {
    totalAlerts: 10,
    totalTickets: 4,
    openTickets: 1,
    resolvedTickets: 3,
    totalDowntimeMinutes: 95,
    mttr: 31,
    mtbf: 2.5,
    inconsistencies: 0,
  },
  alertsByType: { CURRENT: 3, VIBRATION: 7 },
  alertsByDay: [{ day: '2026-09-28', count: 10 }],
  downtimeByDay: [{ day: '2026-09-28', minutes: 95 }],
  machineStats: [
    {
      machineId: 'm1',
      machineName: 'Presse',
      zone: '',
      brand: 'X',
      totalAlerts: 4,
      totalDowntime: 95,
      mttr: 31,
      status: 'RUNNING',
    },
  ],
  techStats: [],
  ...overrides,
});

describe('analytics mapper', () => {
  it('renomme les ordres par machine et normalise la zone vide', () => {
    const kpis = toAnalyticsKpis(dto());
    expect(kpis.machines[0]).toMatchObject({ repairOrders: 4, downtimeMinutes: 95, zone: null });
    expect(kpis.summary).toMatchObject({
      totalRepairOrders: 4,
      openRepairOrders: 1,
      mttrMinutes: 31,
      mtbfDays: 2.5,
    });
  });

  it('trie les alertes par type et calcule leur part', () => {
    expect(toAnalyticsKpis(dto()).alertsByType).toEqual([
      { sensorType: 'VIBRATION', count: 7, share: 70 },
      { sensorType: 'CURRENT', count: 3, share: 30 },
    ]);
  });

  it('ne produit jamais NaN sur un total nul ou une valeur absente', () => {
    const kpis = toAnalyticsKpis(
      dto({ summary: { ...dto().summary, totalAlerts: 0, mttr: null as unknown as number } }),
    );
    expect(kpis.alertsByType.every((row) => row.share === 0)).toBe(true);
    expect(kpis.summary.mttrMinutes).toBe(0);
  });

  it("n'envoie que les cles lues par le controleur", () => {
    expect(
      Object.keys(
        toKpiParams({
          from: 'a',
          to: null,
          zone: null,
          machineId: null,
          userId: null,
          priority: 'HIGH',
        }),
      ),
    ).toEqual(['from', 'to', 'zone', 'machineId', 'userId', 'priority']);
  });

  it('aplatit la vue groupee et garde le total reconciliable', () => {
    const digest = toRepairOrderDigest({
      groups: [
        {
          machine: { id: 'm1', name: 'Presse', zone: null },
          count: 2,
          highestPriority: 'HIGH',
          latestCreatedAt: '2026-09-29T08:00:00Z',
          latestPreview: '',
          latestErrorCode: 'E12',
        },
      ],
      page: 0,
      pageSize: 5,
      totalGroups: 1,
      totalOrders: 2,
    });
    expect(digest.rows[0]).toMatchObject({
      machineId: 'm1',
      count: 2,
      latestPreview: null,
      latestErrorCode: 'E12',
    });
    expect(digest.totalOrders).toBe(2);
  });

  it('ecarte les comptes desactives et trie par nom', () => {
    expect(
      toUserOptions([
        { id: '2', name: 'Zoé', role: 'TECHNICIAN' },
        { id: '1', name: 'Ali', role: 'TECHNICIAN' },
        { id: '3', name: 'Ancien', role: 'TECHNICIAN', isActive: false },
      ]),
    ).toEqual([
      { id: '1', name: 'Ali' },
      { id: '2', name: 'Zoé' },
    ]);
  });
});

describe('periodRange', () => {
  const now = new Date(2026, 8, 29, 14, 30);

  it("« aujourd'hui » part de minuit LOCAL, pas UTC", () => {
    expect(periodRange('today', { from: null, to: null }, now)).toEqual({
      from: new Date(2026, 8, 29).toISOString(),
      to: null,
    });
  });

  it('les periodes glissantes remontent de N jours', () => {
    const { from } = periodRange('7d', { from: null, to: null }, now);
    expect(now.getTime() - Date.parse(from!)).toBe(7 * 86_400_000);
  });

  it('la periode personnalisee inclut le jour de fin entier', () => {
    const range = periodRange(
      'custom',
      { from: new Date(2026, 8, 1, 10), to: new Date(2026, 8, 3) },
      now,
    );
    expect(range.from).toBe(new Date(2026, 8, 1).toISOString());
    expect(range.to).toBe(new Date(2026, 8, 3, 23, 59, 59, 999).toISOString());
  });
});
