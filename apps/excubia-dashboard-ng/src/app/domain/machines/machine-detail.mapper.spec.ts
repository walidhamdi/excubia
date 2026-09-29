import { describe, expect, it } from 'vitest';
import { toFaultRecord, toJetsonCameras, toJetsonHealth } from './machine-detail.mapper';
import type { FaultRecordDto } from './machine-detail.dto';

describe('toJetsonHealth', () => {
  it('distingue l absence de boitier de l absence de heartbeat', () => {
    expect(toJetsonHealth({ online: false, reason: 'no_jetson_bound' })).toEqual({
      kind: 'no-jetson',
    });
    expect(toJetsonHealth({ online: false, reason: 'no_heartbeat' })).toEqual({
      kind: 'no-heartbeat',
    });
  });

  it('ne fabrique pas de zero pour une mesure absente', () => {
    const health = toJetsonHealth({
      online: true,
      status: 'online',
      lastSeenAt: '2026-09-29T10:00:00Z',
      ageSeconds: 3,
      uptimeSeconds: 120,
      cpuTempC: null,
      cpuPercent: 12,
      memoryPercent: null,
      camerasConfigured: 2,
      ocrActive: true,
      lastKnownIp: null,
      lastHeartbeatAt: null,
      lastProbedAt: null,
    });
    expect(health).toMatchObject({ kind: 'reported', cpuTempC: null, cpuPercent: 12, cameras: 2 });
  });
});

describe('toFaultRecord', () => {
  const dto: FaultRecordDto = {
    id: 'r1',
    errorCode: null,
    description: 'Surintensité',
    priority: 'HIGH',
    status: 'RESOLVED',
    metric: 'CURRENT',
    openedAt: '2026-09-29T10:00:00Z',
    resolvedAt: null,
    closedAt: null,
    minutesToResolve: null,
    resolvedBy: null,
    report: null,
    actionTaken: null,
    partsUsed: null,
    photos: null,
    audio: null,
    feedbackType: null,
  };

  it('n a rien a deplier sans rapport, geste, piece ni enregistrement', () => {
    expect(toFaultRecord(dto)).toMatchObject({ hasDetails: false, partsUsed: [], photos: [] });
    expect(toFaultRecord({ ...dto, partsUsed: ['roulement'] }).hasDetails).toBe(true);
  });
});

describe('toJetsonCameras', () => {
  it('ne propose aucun flux pour une camera hors ligne', () => {
    const cameras = toJetsonCameras(
      {
        cameras: [
          { id: 'csi0', label: 'Écran', status: 'detected', port: 8081, device: 0 },
          { id: 'usb1', status: 'offline', port: 8082 },
        ],
      },
      '10.0.0.5',
    );
    expect(cameras.map((camera) => camera.streamUrl)).toEqual([
      'http://10.0.0.5:8081/video?device=0',
      null,
    ]);
  });
});
