import { machineStatusFor } from './machine-status-map';

describe('machineStatusFor', () => {
  it.each([
    ['OFF', 'OFF'],
    ['STANDBY', 'IDLE'],
    ['RUNNING', 'RUNNING'],
    ['PEAK', 'RUNNING'],
    ['OVERCURRENT', 'ERROR'],
    ['ERROR', 'ERROR'],
    ['RED', 'ERROR'],
    ['GREEN', 'RUNNING'],
    ['ORANGE', 'IDLE'],
  ])('traduit %s en %s', (band, expected) => {
    expect(machineStatusFor(band)).toEqual({ status: expected, known: true });
  });

  /**
   * NON-REGRESSION. `handleFusionEvent` passe le litteral 'IDLE' ; la table ne
   * l'avait pas ; le repli le transformait en 'OFF'. Une machine au ralenti
   * etait enregistree A L'ARRET, et le seul symptome etait un temps d'arret
   * trop grand que personne ne pouvait expliquer.
   */
  it('traduit IDLE en IDLE — pas en OFF', () => {
    expect(machineStatusFor('IDLE')).toEqual({ status: 'IDLE', known: true });
  });

  it('accepte tout ce que les quatre appelants savent produire', () => {
    // classifyCurrent · classifyTower · handleVisionEvent · handleFusionEvent
    const emitted = [
      'OFF', 'STANDBY', 'RUNNING', 'PEAK', 'OVERCURRENT',
      'RED', 'ORANGE', 'GREEN',
      'ERROR', 'IDLE',
    ];
    for (const band of emitted) {
      expect(machineStatusFor(band).known).toBe(true);
    }
  });

  it('replie sur OFF en le SIGNALANT, jamais en silence', () => {
    // `data.state` arrive brut du fil sur les chemins vision et fusion : une
    // mise a jour de firmware peut y mettre n'importe quoi.
    expect(machineStatusFor('NORMAL')).toEqual({ status: 'OFF', known: false });
    expect(machineStatusFor('ANOMALY')).toEqual({ status: 'OFF', known: false });
    expect(machineStatusFor('')).toEqual({ status: 'OFF', known: false });
  });

  it('ne se laisse pas berner par les proprietes heritees d’Object', () => {
    // `STATUS_MAP['constructor']` rendrait une fonction sur un objet nu mal
    // construit — et `known: true` sur une bande qui n'existe pas.
    expect(machineStatusFor('constructor').known).toBe(false);
    expect(machineStatusFor('toString').known).toBe(false);
  });
});
