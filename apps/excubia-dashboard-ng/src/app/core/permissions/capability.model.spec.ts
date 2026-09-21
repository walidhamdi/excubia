import { describe, expect, it } from 'vitest';
import { capabilitiesOf } from './capability.model';

/**
 * Miroir de la matrice appliquee par le serveur. Ces tests documentent
 * l'intention : si le serveur change ses regles, ils doivent echouer pour
 * qu'on pense a aligner l'UI.
 */
describe('capabilitiesOf', () => {
  it('donne au SUPER_ADMIN la gestion des societes', () => {
    expect(capabilitiesOf('SUPER_ADMIN')).toContain('company:create');
  });

  it('interdit au CLIENT_ADMIN de gerer les societes', () => {
    const capabilities = capabilitiesOf('CLIENT_ADMIN');
    expect(capabilities).not.toContain('company:create');
    expect(capabilities).not.toContain('company:read');
  });

  it('autorise le CLIENT_ADMIN sur zones, machines et personnel', () => {
    const capabilities = capabilitiesOf('CLIENT_ADMIN');
    expect(capabilities).toContain('zone:manage');
    expect(capabilities).toContain('machine:manage');
    expect(capabilities).toContain('staff:manage');
  });

  it('limite le TECHNICIAN a la lecture des machines', () => {
    expect(capabilitiesOf('TECHNICIAN')).toEqual(['machine:read']);
  });

  it("n'accorde rien sans role", () => {
    expect(capabilitiesOf(null)).toEqual([]);
  });
});
