import { CurrentWindowBuffer } from '../ml/current-window-buffer';
import { isStuckCurrent } from './sensor-thresholds';

/**
 * EXCUBIA-25 — la regle juge les fenetres REELLES du tampon (60 s, ddof = 1),
 * pas des chiffres poses a la main : 2 min de releves toutes les 2 s.
 */
const windowsOf = (value: (i: number) => number) => {
  const buffer = new CurrentWindowBuffer();
  return Array.from({ length: 60 }, (_, i) => buffer.push('m', { ts: 1000 + 2 * i, value: value(i) })).flat();
};

describe('isStuckCurrent', () => {
  it('signale un capteur fige a 3,5 A — le cas que le modele rate (0/50)', () => {
    const windows = windowsOf(() => 3.5);
    expect(windows.length).toBeGreaterThan(0);
    expect(windows.every(isStuckCurrent)).toBe(true);
  });

  it('se tait sur une marche normale, et sur une machine a l arret ou en veille', () => {
    expect(windowsOf((i) => 3.5 + 0.6 * Math.sin(i)).some(isStuckCurrent)).toBe(false);
    expect(windowsOf(() => 0.4).some(isStuckCurrent)).toBe(false);
  });
});
