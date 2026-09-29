import { describe, expect, it } from 'vitest';
import type { EscalationRule } from '@domain/escalation/escalation.model';
import { eligibleRecipients, groupRules } from './escalation-view';

const rule = (id: string, patch: Partial<EscalationRule> = {}): EscalationRule => ({
  id,
  companyId: 'c',
  name: id,
  machineId: null,
  zone: null,
  machineType: null,
  brand: null,
  priority: null,
  isDefault: false,
  isActive: true,
  levels: [],
  ...patch,
});

describe('groupRules', () => {
  it('suit l ordre d appariement du serveur : machine, zones, sans zone, defaut', () => {
    const groups = groupRules([
      rule('def', { isDefault: true }),
      rule('b', { zone: 'Zone B' }),
      rule('brand', { brand: 'KOMAX' }),
      rule('m', { machineId: 'm1', zone: 'Zone A' }),
      rule('a', { zone: 'Zone A' }),
    ]);
    expect(groups.map((g) => [g.key, g.rules.map((r) => r.id)])).toEqual([
      ['machine', ['m']],
      ['zone:Zone A', ['a']],
      ['zone:Zone B', ['b']],
      ['any', ['brand']],
      ['default', ['def']],
    ]);
  });
});

describe('eligibleRecipients', () => {
  const karim = { id: 'k', name: 'Karim', zoneLabels: ['Zone A'] };
  const lina = { id: 'l', name: 'Lina', zoneLabels: [] };

  it('restreint a la zone de la regle', () => {
    expect(eligibleRecipients([karim, lina], 'zone a')).toEqual([karim]);
  });

  it('retombe sur toute la societe quand la zone est vide de personnel', () => {
    expect(eligibleRecipients([karim, lina], 'Zone Z')).toEqual([karim, lina]);
    expect(eligibleRecipients([karim, lina], null)).toEqual([karim, lina]);
  });
});
