import { faultStateAt, isFaulted, type FaultPlan } from './fault-schedule';

const T0 = new Date('2026-08-01T10:00:00.000Z');
const at = (seconds: number) => T0.getTime() + seconds * 1000;

const plan = (over: Partial<FaultPlan> = {}): FaultPlan => ({
  faultArmedAt: T0,
  faultAfterSec: 30,
  faultDurationSec: 20,
  faultRepeatSec: null,
  ...over,
});

describe('faultStateAt', () => {
  it('reste sain tant que rien n est arme', () => {
    expect(faultStateAt(plan({ faultArmedAt: null }), at(9999))).toEqual({
      phase: 'healthy',
      secondsLeft: null,
    });
  });

  it('compte a rebours avant le declenchement', () => {
    expect(faultStateAt(plan(), at(0))).toEqual({ phase: 'pending', secondsLeft: 30 });
    expect(faultStateAt(plan(), at(24))).toEqual({ phase: 'pending', secondsLeft: 6 });
  });

  it('declenche a l echeance exacte, pas avant', () => {
    expect(faultStateAt(plan(), at(29.9)).phase).toBe('pending');
    expect(faultStateAt(plan(), at(30)).phase).toBe('faulted');
  });

  it('compte a rebours pendant la panne puis revient au sain', () => {
    expect(faultStateAt(plan(), at(35))).toEqual({
      phase: 'faulted',
      secondsLeft: 15,
      episode: { startedAtMs: at(30), plannedEndAtMs: at(50), cycleIndex: 0 },
    });
    expect(faultStateAt(plan(), at(49.9)).phase).toBe('faulted');
    expect(faultStateAt(plan(), at(50))).toEqual({ phase: 'healthy', secondsLeft: null });
    expect(faultStateAt(plan(), at(99999)).phase).toBe('healthy');
  });

  it('sans duree, la panne dure jusqu a reinitialisation', () => {
    const p = plan({ faultDurationSec: null });
    expect(faultStateAt(p, at(29)).phase).toBe('pending');
    expect(faultStateAt(p, at(30))).toEqual({
      phase: 'faulted',
      secondsLeft: null,
      // Pas de fin prevue : la panne court jusqu'a reinitialisation.
      episode: { startedAtMs: at(30), plannedEndAtMs: null, cycleIndex: 0 },
    });
    expect(faultStateAt(p, at(999999)).phase).toBe('faulted');
  });

  it('traite 0 comme une absence de duree', () => {
    expect(faultStateAt(plan({ faultDurationSec: 0 }), at(9999)).phase).toBe('faulted');
  });

  it('declenche immediatement quand le delai est nul', () => {
    expect(faultStateAt(plan({ faultAfterSec: 0 }), at(0)).phase).toBe('faulted');
  });

  describe('cycles repetes', () => {
    // arme, 10 s d attente, puis 20 s de panne toutes les 60 s
    const cycle = plan({ faultAfterSec: 10, faultDurationSec: 20, faultRepeatSec: 60 });

    it('alterne panne et sain a la periode demandee', () => {
      expect(faultStateAt(cycle, at(5)).phase).toBe('pending');
      expect(faultStateAt(cycle, at(10)).phase).toBe('faulted');
      expect(faultStateAt(cycle, at(29)).phase).toBe('faulted');
      // fenetre saine du premier cycle
      expect(faultStateAt(cycle, at(30))).toEqual({ phase: 'pending', secondsLeft: 40 });
      // deuxieme cycle
      expect(faultStateAt(cycle, at(70)).phase).toBe('faulted');
      expect(faultStateAt(cycle, at(90)).phase).toBe('pending');
      // et encore trois heures plus tard
      expect(faultStateAt(cycle, at(10 + 180 * 60)).phase).toBe('faulted');
    });

    it('une duree qui remplit la periode est une panne permanente', () => {
      const p = plan({ faultAfterSec: 0, faultDurationSec: 60, faultRepeatSec: 60 });
      expect(faultStateAt(p, at(30))).toEqual({
        phase: 'faulted',
        secondsLeft: null,
        // UN SEUL episode continu : le signal ne repasse jamais par le sain, il
        // n'y a donc pas de frontiere de cycle a decrire.
        episode: { startedAtMs: at(0), plannedEndAtMs: null, cycleIndex: 0 },
      });
      expect(faultStateAt(p, at(120)).phase).toBe('faulted');
      expect(faultStateAt(p, at(120)).episode?.cycleIndex).toBe(0);
    });

    it('numerote les repetitions et borne chacune separement', () => {
      // 3e repetition : demarre a 10 + 2x60 = 130 s, finit a 150 s.
      expect(faultStateAt(cycle, at(140))).toEqual({
        phase: 'faulted',
        secondsLeft: 10,
        episode: { startedAtMs: at(130), plannedEndAtMs: at(150), cycleIndex: 2 },
      });
    });

    it('donne les MEMES bornes partout dans un meme episode', () => {
      // Le 2e cycle court de 70 a 90 s. Ou qu'on observe a l'interieur, les
      // bornes doivent etre identiques — c'est ce qui distingue un instant
      // CALCULE d'un instant observe au tick.
      const bornes = [70, 80, 89].map((s) => faultStateAt(cycle, at(s)).episode);
      for (const b of bornes) {
        expect(b).toEqual({ startedAtMs: at(70), plannedEndAtMs: at(90), cycleIndex: 1 });
      }
    });
  });

  it('n expose aucun episode hors panne', () => {
    // L'invariant : `episode` est present SI ET SEULEMENT SI phase vaut
    // `faulted`. Un appelant ne peut pas lire les bornes d'un episode qui
    // n'existe pas.
    expect(faultStateAt(plan({ faultArmedAt: null }), at(9999)).episode).toBeUndefined();
    expect(faultStateAt(plan(), at(0)).episode).toBeUndefined(); // pending
    expect(faultStateAt(plan(), at(50)).episode).toBeUndefined(); // revenu au sain
    const cycle = plan({ faultAfterSec: 10, faultDurationSec: 20, faultRepeatSec: 60 });
    expect(faultStateAt(cycle, at(30)).episode).toBeUndefined(); // entre deux cycles
  });

  it('ignore un instant d armement illisible plutot que de paniquer', () => {
    expect(faultStateAt(plan({ faultArmedAt: 'pas une date' }), at(0)).phase).toBe('healthy');
  });
});

describe('isFaulted', () => {
  it('resume la phase en un booleen', () => {
    expect(isFaulted(plan(), at(0))).toBe(false);
    expect(isFaulted(plan(), at(35))).toBe(true);
  });
});
