import { describe, expect, it } from 'vitest';
import { toCoverageReport, toEscalationRule, toRecipient, toRuleBody } from './escalation.mapper';
import type { EscalationRuleDto } from './escalation.dto';
import type { CreateRuleCommand } from './escalation.model';

const rule: EscalationRuleDto = {
  id: 'r1',
  companyId: 'c1',
  name: 'Zone A',
  machineId: '',
  zone: 'Zone A',
  machineType: null,
  brand: '',
  priority: null,
  isDefault: false,
  isActive: true,
  levels: [
    { id: 'l2', ruleId: 'r1', name: 'Chef', level: 2, delayMinutes: 30, channels: ['SMS'], createdAt: '2026-01-02', users: [] },
    { id: 'l1b', ruleId: 'r1', name: 'Tech B', level: 1, delayMinutes: 10, channels: ['push'], createdAt: '2026-01-03', users: [] },
    {
      id: 'l1a',
      ruleId: 'r1',
      name: 'Tech A',
      level: 1,
      delayMinutes: 0,
      channels: null,
      createdAt: '2026-01-01',
      users: [{ id: 'j1', levelId: 'l1a', userId: 'u1' }],
    },
  ],
};

describe('toEscalationRule', () => {
  it('trie par rang puis par creation et signale les rangs en double', () => {
    const mapped = toEscalationRule(rule);
    expect(mapped.levels.map((l) => l.id)).toEqual(['l1a', 'l1b', 'l2']);
    expect(mapped.levels.map((l) => l.duplicateRank)).toEqual([true, true, false]);
  });

  it('aplatit les destinataires, normalise les canaux et les chaines vides', () => {
    const mapped = toEscalationRule(rule);
    expect(mapped.levels[0]?.userIds).toEqual(['u1']);
    expect(mapped.levels[0]?.channels).toEqual([]);
    expect(mapped.levels[2]?.channels).toEqual(['sms']);
    expect(mapped.machineId).toBeNull();
    expect(mapped.brand).toBeNull();
  });
});

describe('toRuleBody', () => {
  const command: CreateRuleCommand = {
    name: '  Critique  ',
    machineId: null,
    zone: ' ',
    brand: 'KOMAX',
    machineType: null,
    priority: null,
    isDefault: true,
    isActive: true,
    companyId: null,
    levels: [
      { id: 'l9', name: ' ', delayMinutes: 5, channels: ['push'], userIds: ['u1'] },
      { name: 'Chef', delayMinutes: 20, channels: [], userIds: [] },
    ],
  };

  it('renumerote les rangs selon la position et nomme les niveaux vides', () => {
    const body = toRuleBody(command);
    expect(body.levels.map((l) => [l.level, l.name])).toEqual([
      [1, 'Niveau 1'],
      [2, 'Chef'],
    ]);
    expect(body.levels[0]?.id).toBe('l9');
    expect('id' in body.levels[1]!).toBe(false);
  });

  it("n'envoie ni priorite vide ni companyId absent (Joi refuse les cles inattendues)", () => {
    const body = toRuleBody(command);
    expect(body.name).toBe('Critique');
    expect(body.zone).toBeNull();
    expect('priority' in body).toBe(false);
    expect('companyId' in body).toBe(false);
    expect(toRuleBody({ ...command, companyId: 'c2', priority: 'HIGH' })).toMatchObject({
      companyId: 'c2',
      priority: 'HIGH',
    });
  });
});

describe('toCoverageReport / toRecipient', () => {
  it('deduit les machines sans politique mais silencieuses', () => {
    const report = toCoverageReport({ machines: [], total: 5, missing: 3, missingAndActive: 1, fallbackOnly: 1 });
    expect(report.missingSilent).toBe(2);
  });

  it('decoupe les libelles de zone', () => {
    expect(toRecipient({ id: 'u', name: 'Karim', zone: 'Zone A, Zone B,' }).zoneLabels).toEqual(['Zone A', 'Zone B']);
  });
});
