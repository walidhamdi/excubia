import type { HeartbeatDto, SystemHealthDto } from './system-health.dto';
import type { JetsonVitals, Level, SystemHealth } from './system-health.model';

const MB = 1024 * 1024;
const toMb = (bytes: number | undefined): number => Math.round((bytes ?? 0) / MB);

/** Seuils du tableau React : orange au-dela de `warn`, rouge au-dela de `danger`. */
export const levelOf = (value: number | null, warn: number, danger: number): Level => {
  if (value === null || !Number.isFinite(value)) return 'unknown';
  if (value > danger) return 'danger';
  if (value > warn) return 'warn';
  return 'ok';
};

const toVitals = (hb: HeartbeatDto): JetsonVitals => ({
  online: hb.online === true,
  ageSeconds: hb.ageSeconds ?? 0,
  uptimeSeconds: hb.uptimeSeconds ?? 0,
  cpuTempC: hb.cpuTempC ?? null,
  cpuPercent: hb.cpuPercent ?? null,
  memoryPercent: hb.memoryPercent ?? null,
  tempLevel: levelOf(hb.cpuTempC ?? null, 60, 75),
  cpuLevel: levelOf(hb.cpuPercent ?? null, 60, 80),
  memoryLevel: levelOf(hb.memoryPercent ?? null, 60, 80),
  cameras: hb.camerasConfigured ?? 0,
  ocrActive: hb.ocrActive === true,
});

/**
 * Fusionne la sante serveur et les heartbeats.
 *
 * Jointure par l'id de MACHINE (`heartbeat.machine.id`) : le heartbeat
 * appartient au boitier et ne porte pas de `machineId` a plat — la version
 * React comparait ce champ inexistant, et n'affichait jamais de constantes.
 */
export const toSystemHealth = (
  dto: SystemHealthDto,
  heartbeats: readonly HeartbeatDto[],
): SystemHealth => {
  const byMachine = new Map<string, HeartbeatDto>();
  for (const hb of heartbeats) {
    if (hb.machine?.id) byMachine.set(hb.machine.id, hb);
  }

  const heapUsedMb = toMb(dto.server?.memoryUsage?.heapUsed);
  const heapTotalMb = toMb(dto.server?.memoryUsage?.heapTotal);
  const heapPercent =
    heapTotalMb > 0 ? Math.min(100, Math.round((heapUsedMb / heapTotalMb) * 100)) : 0;

  return {
    server: {
      uptimeSeconds: dto.server?.uptime ?? 0,
      nodeVersion: dto.server?.nodeVersion ?? '—',
      platform: dto.server?.platform ?? '—',
      heapUsedMb,
      heapTotalMb,
      rssMb: toMb(dto.server?.memoryUsage?.rss),
      heapPercent,
      heapLevel: heapTotalMb > 0 ? levelOf(heapPercent, 70, 80) : 'unknown',
    },
    database: {
      machines: dto.database?.totalMachines ?? 0,
      events: dto.database?.totalEvents ?? 0,
      repairOrders: dto.database?.totalTickets ?? 0,
      openRepairOrders: dto.database?.openTickets ?? 0,
      users: dto.database?.totalUsers ?? 0,
    },
    equipped: (dto.jetsons ?? [])
      .map((jetson) => {
        const hb = byMachine.get(jetson.machineId);
        return {
          machineId: jetson.machineId,
          machineName: jetson.machineName,
          matricule: jetson.matricule,
          zone: jetson.zone || null,
          ip: jetson.ip || null,
          sensors: Array.isArray(jetson.sensors)
            ? jetson.sensors.filter((s): s is string => typeof s === 'string')
            : [],
          registeredAt: jetson.registeredAt ?? null,
          machineStatus: jetson.status,
          vitals: hb ? toVitals(hb) : null,
        };
      })
      .sort((a, b) => a.machineName.localeCompare(b.machineName, 'fr')),
    unequipped: (dto.machinesWithoutJetson ?? [])
      .map((m) => ({ id: m.id, name: m.name, zone: m.zone || null }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
  };
};
