import { describe, expect, it } from 'vitest';
import { toMachine } from './machine.mapper';
import type { MachineDto } from './machine.dto';

const baseDto: MachineDto = {
  id: 'machine-1',
  name: 'PRESSE-07',
  type: 'presse',
  brand: 'bosch',
  line: null,
  zone: 'Atelier Demo',
  status: 'OFF',
  matricule: '68b65bf5-0535-441a-8a63-adae2fd2cec5',
  lastKnownIp: null,
  companyId: 'company-a',
  zoneId: null,
};

describe('toMachine', () => {
  it('derive isLinked de la presence d une adresse IP', () => {
    // Absence d'adresse = aucun Jetson ne s'est enrole sur ce matricule. La
    // notion metier est nommee, plutot que laissee a l'interpretation des vues.
    expect(toMachine(baseDto).jetson).toEqual({ lastKnownIp: null, isLinked: false });
    expect(toMachine({ ...baseDto, lastKnownIp: '192.168.1.30' }).jetson).toEqual({
      lastKnownIp: '192.168.1.30',
      isLinked: true,
    });
  });

  it('remplace le libelle texte par la reference de zone', () => {
    // L'API expose `zone` (texte) ET `assignedZone` ; le domaine ne garde que
    // l'objet, pour qu'aucune vue ne puisse lire l'un en ignorant l'autre.
    const assigned = toMachine({
      ...baseDto,
      zoneId: 'zone-1',
      assignedZone: { id: 'zone-1', name: 'Atelier Demo' },
    });
    expect(assigned.zone).toEqual({ id: 'zone-1', name: 'Atelier Demo' });
    expect(toMachine(baseDto).zone).toBeNull();
  });

  it('aplatit les lignes de jointure des techniciens', () => {
    const machine = toMachine({
      ...baseDto,
      technicians: [{ technician: { id: 'u1', name: 'Ali', email: 'ali@demo.local' } }],
    });
    expect(machine.technicians).toEqual([{ id: 'u1', name: 'Ali', email: 'ali@demo.local' }]);
  });

  it('expose une liste vide plutot qu undefined quand la relation est absente', () => {
    expect(toMachine(baseDto).technicians).toEqual([]);
  });
});
