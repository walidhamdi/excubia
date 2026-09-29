import { describe, expect, it } from 'vitest';
import { latestSignal, toAdoptBody, toDeclareBody, toJetson, toSensorReport } from './jetsons.mapper';
import type { JetsonDto } from './jetsons.dto';

const dto = (overrides: Partial<JetsonDto> = {}): JetsonDto => ({
  id: 'j1',
  matricule: 'abcdef12-3456-7890',
  label: null,
  companyId: null,
  machineId: null,
  lastKnownIp: null,
  lastHeartbeatAt: null,
  lastSeenAt: null,
  source: 'manual',
  status: 'UNALLOCATED',
  online: false,
  ...overrides,
});

describe('jetsons mapper', () => {
  it('nomme un boitier sans libelle par le debut de son matricule', () => {
    expect(toJetson(dto()).displayName).toBe('abcdef12');
    expect(toJetson(dto({ label: '  Atelier 3 ' })).displayName).toBe('Atelier 3');
  });

  it('retient le plus recent des deux signes de vie', () => {
    const jetson = toJetson(dto({ lastHeartbeatAt: '2026-09-29T10:00:00Z', lastSeenAt: '2026-09-29T11:00:00Z' }));
    expect(jetson.lastSignalAt).toBe('2026-09-29T11:00:00Z');
    expect(latestSignal(null, undefined)).toBeNull();
  });

  it('aplatit machine, societe et sante', () => {
    const jetson = toJetson(
      dto({
        machine: { id: 'm1', name: 'Presse', zone: 'A', companyId: 'c1' },
        company: { id: 'c1', name: 'Usine', slug: 'usine' },
        heartbeat: { status: 'online', lastSeenAt: '2026-09-29T10:00:00Z', uptimeSeconds: 60, cpuTempC: 51 },
      }),
    );
    expect(jetson.machine).toEqual({ id: 'm1', name: 'Presse', zone: 'A' });
    expect(jetson.companyName).toBe('Usine');
    expect(jetson.health).toEqual({ uptimeSeconds: 60, cpuTempC: 51 });
  });

  it('diagnostique les capteurs declares, observes et silencieux', () => {
    const report = toSensorReport({
      declared: ['current', 'vibration'],
      observed: [
        { type: 'CURRENT', count: 10, lastAt: '2026-09-29T10:00:00Z' },
        { type: 'TOWER', count: 2, lastAt: null },
      ],
      since: '2026-09-01T00:00:00Z',
    });
    expect(report.rows.map((row) => [row.type, row.diagnostic])).toEqual([
      ['CURRENT', 'ok'],
      ['TOWER', 'undeclared'],
      ['vibration', 'silent'],
    ]);
  });

  it("ne reproche rien a un capteur observe quand l'appareil n'a rien declare", () => {
    const report = toSensorReport({ declared: [], observed: [{ type: 'CURRENT', count: 1, lastAt: null }], since: null });
    expect(report.rows[0]?.diagnostic).toBe('ok');
  });

  it("n'envoie que les champs renseignes (Joi refuse l'inconnu, le serveur genere le matricule)", () => {
    expect(toDeclareBody({ label: '  ', matricule: '', companyId: null })).toEqual({});
    expect(toDeclareBody({ label: 'J3', matricule: ' m-1 ', companyId: 'c1' })).toEqual({
      label: 'J3',
      matricule: 'm-1',
      companyId: 'c1',
    });
    expect(toAdoptBody({ matricule: 'm-1', label: null, companyId: null })).toEqual({ matricule: 'm-1' });
  });
});
