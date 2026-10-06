import { describe, expect, it } from 'vitest';
import type { HeartbeatDto, MlStatusDto, SystemHealthDto } from './system-health.dto';
import { levelOf, toAiHealth, toSystemHealth } from './system-health.mapper';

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

const mlStatus = (
  status: MlStatusDto['sidecar']['status'],
  over: Partial<MlStatusDto> = {},
): MlStatusDto => ({
  scoringEnabled: true,
  mode: 'shadow',
  sidecar: {
    status,
    url: 'http://excubia-ml:8000',
    modelVersion: 'v2',
    probeLatencyMs: status === 'ok' ? 12 : null,
    error: null,
    checkedAt: '2026-09-29T10:00:00Z',
  },
  breaker: { open: false, openUntil: null, consecutiveFailures: 0 },
  lastScoredWindowAt: '2026-09-29T09:59:50Z',
  unscoredWindows: { count: 0, sinceMinutes: 15 },
  ...over,
});

describe('ai health mapper', () => {
  it('ok quand le modele repond et que le pipeline suit', () => {
    expect(toAiHealth(mlStatus('ok')).level).toBe('ok');
  });

  it('warn quand le modele repond mais que le pipeline vient d echouer', () => {
    const breaker = { open: true, openUntil: '2026-09-29T10:01:00Z', consecutiveFailures: 5 };
    const ai = toAiHealth(mlStatus('ok', { breaker }));
    expect(ai.level).toBe('warn');
    expect(ai.breakerOpenUntil).toBe('2026-09-29T10:01:00Z');
    expect(toAiHealth(mlStatus('ok', { unscoredWindows: { count: 3, sinceMinutes: 15 } })).level)
      .toBe('warn');
  });

  it('danger des que le modele n est pas lie ou ne repond pas', () => {
    for (const status of ['unreachable', 'model_unavailable', 'not_answering'] as const) {
      expect(toAiHealth(mlStatus(status)).level).toBe('danger');
    }
  });

  it('unknown quand aucun sidecar n est configure', () => {
    expect(toAiHealth(mlStatus('not_configured')).level).toBe('unknown');
  });

  it('ai null quand /ml/status n a pas repondu', () => {
    expect(toSystemHealth(health, []).ai).toBeNull();
    expect(toSystemHealth(health, [], mlStatus('ok')).ai?.status).toBe('ok');
  });
});
