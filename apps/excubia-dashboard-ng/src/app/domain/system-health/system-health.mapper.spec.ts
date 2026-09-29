import { describe, expect, it } from 'vitest';
import type { HeartbeatDto, SystemHealthDto } from './system-health.dto';
import { levelOf, toSystemHealth } from './system-health.mapper';

const MB = 1024 * 1024;

const health: SystemHealthDto = {
  server: {
    uptime: 3600,
    nodeVersion: 'v24',
    platform: 'linux',
    memoryUsage: { heapUsed: 90 * MB, heapTotal: 100 * MB, rss: 200 * MB },
  },
  database: { totalMachines: 2, totalEvents: 10, totalTickets: 3, openTickets: 1, totalUsers: 4 },
  jetsons: [
    {
      machineId: 'm2',
      machineName: 'Tour',
      matricule: 'J2',
      zone: '',
      ip: null,
      sensors: 'oops',
      status: 'IDLE',
    },
    {
      machineId: 'm1',
      machineName: 'Presse',
      matricule: 'J1',
      zone: 'A',
      ip: '10.0.0.1',
      sensors: ['CURRENT', 3],
      status: 'RUNNING',
    },
  ],
  machinesWithoutJetson: [{ id: 'm3', name: 'Four', zone: 'B' }],
};

const heartbeat: HeartbeatDto = {
  jetsonId: 'j1',
  uptimeSeconds: 120,
  cpuTempC: 80,
  cpuPercent: 10,
  memoryPercent: 65,
  camerasConfigured: 1,
  ocrActive: true,
  lastSeenAt: '',
  ageSeconds: 4,
  online: true,
  matricule: 'J1',
  machine: { id: 'm1' },
};

describe('system health mapper', () => {
  it('joint les heartbeats par id de machine imbriquee', () => {
    const result = toSystemHealth(health, [heartbeat]);
    const presse = result.equipped.find((e) => e.machineId === 'm1')!;
    const tour = result.equipped.find((e) => e.machineId === 'm2')!;
    expect(presse.vitals).toMatchObject({
      online: true,
      tempLevel: 'danger',
      cpuLevel: 'ok',
      memoryLevel: 'warn',
    });
    expect(tour.vitals).toBeNull();
  });

  it('tolere des capteurs mal formes et trie par nom', () => {
    const result = toSystemHealth(health, []);
    expect(result.equipped.map((e) => e.machineName)).toEqual(['Presse', 'Tour']);
    expect(result.equipped[0]!.sensors).toEqual(['CURRENT']);
    expect(result.equipped[1]!.sensors).toEqual([]);
  });

  it('convertit la memoire en Mo et en juge le niveau', () => {
    expect(toSystemHealth(health, []).server).toMatchObject({
      heapUsedMb: 90,
      heapTotalMb: 100,
      rssMb: 200,
      heapPercent: 90,
      heapLevel: 'danger',
    });
  });

  it('niveau inconnu pour une mesure absente', () => {
    expect(levelOf(null, 1, 2)).toBe('unknown');
  });
});
