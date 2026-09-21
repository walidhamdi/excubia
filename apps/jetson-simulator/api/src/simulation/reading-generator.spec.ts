import { generateReading, meanOf, type SensorProfile } from './reading-generator';

/**
 * phi = 0 DANS CE FICHIER : ces tests decrivent la COMPOSITION DES PANNES, pas
 * la memoire. Sans memoire, chaque mesure vaut mu + bruit et reste lisible a la
 * main. La memoire a son propre fichier (`ar1-memory.spec.ts`), ou elle est le
 * sujet et non le decor.
 *
 * baselineMin 10 / baselineMax 20 => mu = 15, span = 10.
 */
const profile = (over: Partial<SensorProfile> = {}): SensorProfile => ({
  baselineMin: 10, baselineMax: 20, noise: 0, phi: 0,
  anomalyMode: 'none', anomalyFactor: 3, ...over,
});

/** Alea deterministe : les tests decrivent un comportement, pas une chance. */
const fixed = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

/** Demarre a mu — l'etat d'un capteur qui vient de s'allumer. */
const at = (p: SensorProfile, tick: number, random: () => number) =>
  generateReading(p, tick, meanOf(p), random);

describe('generateReading', () => {
  it('sans bruit ni anomalie : la mesure EST la moyenne', () => {
    // Changement de modele : avant, chaque mesure etait tiree uniformement
    // dans [10, 20] — c'est ce tirage qui produisait le bruit blanc. Le
    // processus tient desormais autour de son centre.
    expect(at(profile(), 0, fixed(0.5)).emit).toBe(15);
  });

  it('le bruit s ajoute autour de la moyenne, pas autour d un tirage', () => {
    // phi = 0 => sigma = noise. gaussian() consomme DEUX tirages.
    const p = profile({ noise: 2 });
    const haut = at(p, 0, fixed(0.5, 0)).emit!;   // cos(0) = +1
    const bas = at(p, 0, fixed(0.5, 0.5)).emit!;  // cos(pi) = -1
    expect(haut).toBeGreaterThan(15);
    expect(bas).toBeLessThan(15);
    // Symetrique autour de mu.
    expect(haut - 15).toBeCloseTo(15 - bas, 10);
  });

  it('spike : impulsion rare, portee a facteur x mu', () => {
    // Le premier tirage decide du pic (< 0.1), les deux suivants alimentent
    // le bruit gaussien.
    // impulsion = mu x (facteur - 1) = 15 x 2 = 30, donc mesure = 45.
    expect(at(profile({ anomalyMode: 'spike' }), 0, fixed(0.05, 0.5, 0.5)).emit).toBe(45);
    // Au-dessus du seuil : mesure normale.
    expect(at(profile({ anomalyMode: 'spike' }), 0, fixed(0.9, 0.5, 0.5)).emit).toBe(15);
  });

  it('spike : c est une PANNE MACHINE, elle nourrit la memoire', () => {
    // L'a-coup est un fait de l'actif, pas un defaut de mesure : il doit
    // laisser une trace dans le processus, qui la resorbera ensuite.
    const s = at(profile({ anomalyMode: 'spike' }), 0, fixed(0.05, 0.5, 0.5));
    expect(s.process).toBe(s.emit);
  });

  it('drift : s eloigne avec le temps, pas au premier tick', () => {
    const p = profile({ anomalyMode: 'drift', anomalyFactor: 1 });
    expect(at(p, 0, fixed(0.5)).emit).toBe(15);
    // span=10, facteur=1, tick=10 => mu decale de +1
    expect(at(p, 10, fixed(0.5)).emit).toBe(16);
  });

  it('dropout : rien n est publie, mais le PROCESSUS a avance', () => {
    // C'est toute la difference entre une panne de DONNEE et une panne
    // MACHINE. Publier 0 ferait croire a une mesure nulle ; et arreter le
    // processus ferait « sauter » les valeurs a la reprise, alors que la
    // machine, elle, n'a pas cesse de tourner.
    const perdu = at(profile({ anomalyMode: 'dropout' }), 0, fixed(0.1, 0.5, 0.5));
    expect(perdu.emit).toBeNull();
    expect(perdu.process).toBe(15);

    const passe = at(profile({ anomalyMode: 'dropout' }), 0, fixed(0.9, 0.5, 0.5));
    expect(passe.emit).not.toBeNull();
  });

  it('target : mu devient la valeur d alarme', () => {
    const p = profile({ anomalyMode: 'target', faultValue: 99 });
    // phi = 0 : le processus s'y etablit immediatement. Avec memoire il y
    // converge en ~10 mesures — voir ar1-memory.spec.ts.
    expect(at(p, 0, fixed(0.5)).emit).toBe(99);
  });

  it('target sans faultValue : repli sur baselineMax x facteur', () => {
    const p = profile({ anomalyMode: 'target', anomalyFactor: 3 });
    expect(at(p, 0, fixed(0.5)).emit).toBe(60);
  });

  it('phi est borne : une valeur >= 1 divergerait', () => {
    const p = profile({ phi: 5, noise: 1 });
    const s = generateReading(p, 0, 1000, fixed(0.5, 0.5));
    // Borne a 0.99 : la valeur reste finie et retourne vers mu.
    expect(Number.isFinite(s.process)).toBe(true);
    expect(s.process).toBeLessThan(1000);
  });
});
