import type { GroupedOrdersDto, KpisDto, UserOptionDto } from './analytics.dto';
import type { AnalyticsKpis, KpiQuery, RepairOrderDigest, UserOption } from './analytics.model';

const finite = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const text = (value: string | null | undefined): string | null =>
  value && value.trim() ? value : null;

/**
 * DTO -> domaine.
 *
 * - `totalAlerts` d'une ligne machine compte des ORDRES, pas des releves : le
 *   domaine le renomme pour qu'aucun tableau ne l'affiche sous le mauvais nom.
 * - `alertsByType` arrive en dictionnaire : trie en liste, avec la part du
 *   total, pour que graphique et exports lisent la meme chose.
 * - chaque nombre est borne a une valeur finie : un `null` serveur ne doit
 *   pas devenir `NaN` a l'ecran.
 */
export const toAnalyticsKpis = (dto: KpisDto): AnalyticsKpis => {
  const totalAlerts = finite(dto.summary?.totalAlerts);
  return {
    summary: {
      totalAlerts,
      totalRepairOrders: finite(dto.summary?.totalTickets),
      openRepairOrders: finite(dto.summary?.openTickets),
      resolvedRepairOrders: finite(dto.summary?.resolvedTickets),
      downtimeMinutes: finite(dto.summary?.totalDowntimeMinutes),
      mttrMinutes: finite(dto.summary?.mttr),
      mtbfDays: finite(dto.summary?.mtbf),
      inconsistencies: finite(dto.summary?.inconsistencies),
    },
    alertsByDay: (dto.alertsByDay ?? []).map(({ day, count }) => ({ day, count: finite(count) })),
    downtimeByDay: (dto.downtimeByDay ?? []).map(({ day, minutes }) => ({
      day,
      minutes: finite(minutes),
    })),
    alertsByType: Object.entries(dto.alertsByType ?? {})
      .map(([sensorType, count]) => ({
        sensorType,
        count: finite(count),
        share: totalAlerts > 0 ? Math.round((finite(count) / totalAlerts) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count),
    machines: (dto.machineStats ?? []).map((row) => ({
      machineId: row.machineId,
      machineName: row.machineName,
      zone: text(row.zone),
      brand: row.brand ?? '',
      repairOrders: finite(row.totalAlerts),
      downtimeMinutes: finite(row.totalDowntime),
      mttrMinutes: finite(row.mttr),
      status: row.status,
    })),
    technicians: (dto.techStats ?? []).map((row) => ({
      userId: row.userId,
      userName: row.userName,
      zone: text(row.zone),
      repairOrders: finite(row.totalTickets),
      resolved: finite(row.resolved),
      mttrMinutes: finite(row.mttr),
      successRate: finite(row.successRate),
      inconsistencies: finite(row.inconsistencies),
    })),
  };
};

/** Parametres de requete : exactement les cles lues par le controleur. */
export const toKpiParams = (query: KpiQuery): Record<string, string | null> => ({
  from: query.from,
  to: query.to,
  zone: query.zone,
  machineId: query.machineId,
  userId: query.userId,
  priority: query.priority,
});

export const toRepairOrderDigest = (dto: GroupedOrdersDto): RepairOrderDigest => ({
  rows: (dto.groups ?? []).map((group) => ({
    machineId: group.machine.id,
    machineName: group.machine.name,
    zone: text(group.machine.zone),
    count: finite(group.count),
    highestPriority: group.highestPriority,
    latestAt: group.latestCreatedAt,
    latestPreview: text(group.latestPreview),
    latestErrorCode: text(group.latestErrorCode),
  })),
  totalOrders: finite(dto.totalOrders),
});

/** Comptes actifs, tries par nom. */
export const toUserOptions = (dtos: readonly UserOptionDto[]): UserOption[] =>
  dtos
    .filter((dto) => dto.isActive !== false)
    .map((dto) => ({ id: dto.id, name: dto.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
