import {
  nextStep,
  orderLevels,
  type LadderLevel,
  type LadderState,
} from './escalation-engine';

const lvl = (
  level: number,
  userIds: string[],
  extra: Partial<LadderLevel> = {},
): LadderLevel => ({
  id: `L${level}`,
  level,
  name: `Niveau ${level}`,
  delayMinutes: 10,
  maxAttempts: 1,
  remindPrevious: true,
  userIds,
  ...extra,
});

// Techs → 10 min → Controleur x3 (toutes les 10 min) → Directeur
const ladder = [
  lvl(1, ['tech1', 'tech2']),
  lvl(2, ['ctrl'], { maxAttempts: 3 }),
  lvl(3, ['dir']),
];

const T0 = new Date('2026-10-06T08:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

/** Fait tourner l'echelle de bout en bout en appliquant chaque pas. */
function run(levels: LadderLevel[], minutes: number[]) {
  let state: LadderState = { levelIndex: null, attempt: 0, nextAt: null };
  return minutes.map((m) => {
    const step = nextStep(state, levels, at(m));
    if (step.action === 'alert') {
      state = {
        levelIndex: step.levelIndex,
        attempt: step.attempt,
        nextAt: step.nextAt,
      };
    }
    return step;
  });
}

describe('nextStep', () => {
  it('alerte le niveau 1 des le demarrage', () => {
    const step = nextStep(
      { levelIndex: null, attempt: 0, nextAt: null },
      ladder,
      T0,
    );
    expect(step).toMatchObject({
      action: 'alert',
      levelIndex: 1,
      attempt: 1,
      alertUserIds: ['tech1', 'tech2'],
    });
    expect(step.action === 'alert' && step.reminders).toEqual([]);
    expect(step.action === 'alert' && step.nextAt).toEqual(at(10));
  });

  it('attend tant que l echeance n est pas passee', () => {
    expect(
      nextStep({ levelIndex: 1, attempt: 1, nextAt: at(10) }, ladder, at(9)),
    ).toEqual({ action: 'wait' });
  });

  it('parcourt techs → controleur x3 avec rappel aux techs → directeur → epuise', () => {
    const steps = run(ladder, [0, 10, 20, 30, 40, 50]);
    expect(
      steps.map((s) =>
        s.action === 'alert' ? `${s.levelIndex}.${s.attempt}` : s.action,
      ),
    ).toEqual(['1.1', '2.1', '2.2', '2.3', '3.1', 'exhaust']);
    // Chaque alerte du controleur relance aussi les techniciens.
    for (const s of steps.slice(1, 4)) {
      expect(s.action === 'alert' && s.alertUserIds).toEqual(['ctrl']);
      expect(s.action === 'alert' && s.reminders.map((r) => r.userIds)).toEqual(
        [['tech1', 'tech2']],
      );
    }
    // Le directeur : rappels aux techs ET au controleur.
    const dir = steps[4];
    expect(
      dir.action === 'alert' && dir.reminders.map((r) => r.level.level),
    ).toEqual([1, 2]);
  });

  it('ne relance pas les niveaux inferieurs quand remindPrevious est faux', () => {
    const levels = [
      lvl(1, ['tech1']),
      lvl(2, ['ctrl'], { remindPrevious: false }),
    ];
    const step = nextStep(
      { levelIndex: 1, attempt: 1, nextAt: at(10) },
      levels,
      at(10),
    );
    expect(step.action === 'alert' && step.reminders).toEqual([]);
  });

  it('saute au niveau suivant quand tous les techniciens ont refuse', () => {
    const levels = [
      lvl(1, ['tech1', 'tech2'], { maxAttempts: 3 }),
      lvl(2, ['ctrl']),
    ];
    const step = nextStep(
      { levelIndex: 1, attempt: 1, nextAt: at(10) },
      levels,
      at(2),
      {
        force: true,
        skipToNextLevel: true,
        declinedUserIds: new Set(['tech1', 'tech2']),
      },
    );
    expect(step).toMatchObject({
      action: 'alert',
      levelIndex: 2,
      attempt: 1,
      alertUserIds: ['ctrl'],
    });
    // Ceux qui ont refuse ne sont pas relances.
    expect(step.action === 'alert' && step.reminders).toEqual([]);
  });

  it('ne realerte pas un technicien qui a refuse', () => {
    const levels = [lvl(1, ['tech1', 'tech2'], { maxAttempts: 2 })];
    const step = nextStep(
      { levelIndex: 1, attempt: 1, nextAt: at(10) },
      levels,
      at(10),
      {
        declinedUserIds: new Set(['tech1']),
      },
    );
    expect(step.action === 'alert' && step.alertUserIds).toEqual(['tech2']);
  });

  it('un niveau sans destinataire avance quand meme (ne boucle pas)', () => {
    const levels = [lvl(1, []), lvl(2, ['ctrl'])];
    const steps = run(levels, [0, 10, 20]);
    expect(
      steps.map((s) => (s.action === 'alert' ? s.levelIndex : s.action)),
    ).toEqual([1, 2, 'exhaust']);
  });

  it('un delai de 0 enchaine au passage suivant, une etape a la fois', () => {
    const levels = [lvl(1, ['t'], { delayMinutes: 0 }), lvl(2, ['c'])];
    const steps = run(levels, [0, 0]);
    expect(
      steps.map((s) => (s.action === 'alert' ? s.levelIndex : s.action)),
    ).toEqual([1, 2]);
  });

  it('reste sur le dernier niveau si la regle a ete raccourcie', () => {
    const step = nextStep(
      { levelIndex: 5, attempt: 1, nextAt: at(10) },
      ladder,
      at(10),
    );
    expect(step).toEqual({ action: 'exhaust', levelIndex: 3 });
  });

  it('ne fait rien sans niveau', () => {
    expect(
      nextStep({ levelIndex: null, attempt: 0, nextAt: null }, [], T0),
    ).toEqual({ action: 'none' });
  });
});

describe('orderLevels', () => {
  it('trie par rang puis par creation', () => {
    const a = { id: 'a', level: 1, createdAt: new Date(2) };
    const b = { id: 'b', level: 1, createdAt: new Date(1) };
    const c = { id: 'c', level: 0, createdAt: new Date(3) };
    expect(orderLevels([a, b, c]).map((l) => l.id)).toEqual(['c', 'b', 'a']);
  });
});
