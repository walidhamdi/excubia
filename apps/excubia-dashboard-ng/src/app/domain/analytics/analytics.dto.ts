/** Reponse brute de `GET /analytics/kpis` (analytics.service.ts#getKpis). */
export interface KpisDto {
  readonly summary: {
    readonly totalAlerts: number;
    readonly totalTickets: number;
    readonly openTickets: number;
    readonly resolvedTickets: number;
    readonly totalDowntimeMinutes: number;
    readonly mttr: number;
    readonly mtbf: number;
    readonly inconsistencies: number;
  };
  readonly alertsByType: Readonly<Record<string, number>>;
  readonly alertsByDay: readonly { readonly day: string; readonly count: number }[];
  readonly downtimeByDay: readonly { readonly day: string; readonly minutes: number }[];
  readonly machineStats: readonly MachineStatDto[];
  readonly techStats: readonly TechStatDto[];
}

export interface MachineStatDto {
  readonly machineId: string;
  readonly machineName: string;
  readonly zone: string;
  readonly brand: string;
  /** Nombre d'ORDRES de la machine, malgre le nom. */
  readonly totalAlerts: number;
  readonly totalDowntime: number;
  readonly mttr: number;
  readonly status: string;
}

export interface TechStatDto {
  readonly userId: string;
  readonly userName: string;
  readonly role: string;
  readonly zone: string | null;
  readonly totalTickets: number;
  readonly resolved: number;
  readonly mttr: number;
  readonly successRate: number;
  readonly inconsistencies: number;
}

/** `GET /repair-orders/grouped` (grouped-orders.query.ts). */
export interface GroupedOrdersDto {
  readonly groups: readonly {
    readonly machine: { readonly id: string; readonly name: string; readonly zone: string | null };
    readonly count: number;
    readonly highestPriority: string;
    readonly latestCreatedAt: string;
    readonly latestPreview: string | null;
    readonly latestErrorCode: string | null;
  }[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalGroups: number;
  readonly totalOrders: number;
}

/** Projection minimale de `GET /users` utile aux filtres. */
export interface UserOptionDto {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly isActive?: boolean;
}
