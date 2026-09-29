import { describe, expect, it } from 'vitest';
import { groupMachinesByZone, matchesSearch } from './machine-groups';
import type { Machine } from '@domain/machines/machine.model';
import type { Zone } from '@domain/zones/zone.model';

const machine = (id: string, zone: { id: string; name: string } | null): Machine => ({
  id,
  name: id,
  type: '',
  brand: '',
  line: null,
  status: 'RUNNING',
  matricule: id,
  companyId: 'c1',
  zone,
  technicians: [],
  jetson: null,
  state: null,
  sleep: null,
  learningMode: 'SHADOW',
  lastEventAt: null,
});

const group = (machines: Machine[], zones: Zone[]) => groupMachinesByZone(machines, zones);

describe('groupMachinesByZone', () => {
  const atelier = { id: 'z1', name: 'Atelier' };
  const presses = { id: 'z2', name: 'Presses' };

  it('garde visibles les machines rattachees quand le referentiel des zones est vide', () => {
    // Regression : les groupes etaient construits depuis le referentiel, donc
    // un echec de chargement des zones faisait disparaitre toute machine rattachee.
    const groups = group([machine('m1', atelier), machine('m2', null)], []);
    expect(groups.map((g) => g.zone?.id ?? null)).toEqual([null, 'z1']);
    expect(groups.flatMap((g) => g.machines).length).toBe(2);
  });

  it('ordonne les groupes selon le referentiel quand il est disponible', () => {
    const zones: Zone[] = [presses, atelier].map((z) => ({
      ...z,
      companyId: 'c1',
      machineCount: 1,
      companyName: null,
    }));
    const groups = group([machine('m1', atelier), machine('m2', presses)], zones);
    expect(groups.map((g) => g.zone?.id)).toEqual(['z2', 'z1']);
  });
});

describe('matchesSearch', () => {
  it('cherche dans le nom, le matricule et la zone, sans tenir compte des accents', () => {
    const target = {
      ...machine('Presse-07', { id: 'z1', name: 'Atelier Émaillage' }),
      matricule: 'abc-123',
    };
    expect(matchesSearch(target, 'presse')).toBe(true);
    expect(matchesSearch(target, 'ABC')).toBe(true);
    expect(matchesSearch(target, 'emaillage')).toBe(true);
    expect(matchesSearch(target, 'tour')).toBe(false);
  });
});
