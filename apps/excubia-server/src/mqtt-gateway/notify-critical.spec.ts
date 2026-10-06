import { shouldNotifyOrder } from './events.gateway';

describe('shouldNotifyOrder — CRITICAL seulement, front montant', () => {
  it('sonne une fois par ordre CRITICAL, jamais pour les autres priorites', () => {
    const seen = new Set<string>();
    expect(shouldNotifyOrder(seen, { id: 'a', priority: 'HIGH' })).toBe(false);
    expect(shouldNotifyOrder(seen, { id: 'b', priority: 'CRITICAL' })).toBe(true);
    expect(shouldNotifyOrder(seen, { id: 'b', priority: 'CRITICAL' })).toBe(false);
    expect(shouldNotifyOrder(seen, { priority: 'CRITICAL' })).toBe(false);
  });

  it('reste borne et oublie les plus anciens', () => {
    const seen = new Set<string>();
    shouldNotifyOrder(seen, { id: 'a', priority: 'CRITICAL' }, 2);
    shouldNotifyOrder(seen, { id: 'b', priority: 'CRITICAL' }, 2);
    shouldNotifyOrder(seen, { id: 'c', priority: 'CRITICAL' }, 2);
    expect([...seen]).toEqual(['b', 'c']);
  });
});
