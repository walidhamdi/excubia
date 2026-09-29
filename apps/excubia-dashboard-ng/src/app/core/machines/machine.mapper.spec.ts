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
  companyId: 'company-a',
  zoneId: null,
};

describe('toMachine', () => {
  it('n expose aucun boitier quand la relation est absente ou nulle', () => {
    // Le boitier n'est plus un champ de la machine mais une relation : une
    // machine sans boitier branche n'a pas de `jetson`, pas un objet vide.
    expect(toMachine(baseDto).jetson).toBeNull();
    expect(toMachine({ ...baseDto, jetson: null }).jetson).toBeNull();
  });

  it('reprend le boitier branche, libelle par defaut sur son matricule', () => {
    const jetson = { id: 'j1', matricule: 'JX-01', label: null, lastKnownIp: '192.168.1.30', online: true };
    expect(toMachine({ ...baseDto, jetson }).jetson).toEqual({
      id: 'j1',
      matricule: 'JX-01',
      label: 'JX-01',
      lastKnownIp: '192.168.1.30',
      online: true,
    });
  });

  it('ne declare pas en ligne un boitier dont la presence est inconnue', () => {
    const jetson = { id: 'j1', matricule: 'JX-01', label: 'Presse 7', lastKnownIp: null };
    expect(toMachine({ ...baseDto, jetson }).jetson?.online).toBe(false);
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
