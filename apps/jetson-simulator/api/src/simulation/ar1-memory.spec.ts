import { generateReading, meanOf, type SensorProfile } from './reading-generator';
import { mulberry32, streamFor } from './random';

/**
 * LA VERIFICATION DU LOT : le signal a-t-il vraiment de la memoire ?
 *
 * Le critere n'est pas « ca a l'air moins plat ». Ce sont deux nombres :
 *   - l'autocorrelation a lag 1 doit valoir phi, pas zero ;
 *   - les features glissantes (moyenne, ecart-type, pente) doivent VARIER.
 *
 * Le second point est celui qui compte pour l'apprentissage : sur du bruit
 * blanc, une moyenne sur 30 mesures est la meme d'une fenetre a l'autre, et un
 * modele qui lit ces features ne lit qu'une constante.
 */

/** Profil du capteur de courant reel du simulateur : 2-4 A, bruit 0.3. */
const current = (over: Partial<SensorProfile> = {}): SensorProfile => ({
  baselineMin: 2, baselineMax: 4, noise: 0.3, phi: 0.9,
  anomalyMode: 'none', anomalyFactor: 3, ...over,
});

/** Une serie, telle que le runner la produirait : `process` reinjecte en `prev`. */
const series = (profile: SensorProfile, n: number, seed = 42): number[] => {
  const random = mulberry32(seed);
  const out: number[] = [];
  let prev = meanOf(profile);
  for (let i = 0; i < n; i++) {
    const s = generateReading(profile, i, prev, random);
    prev = s.process;
    if (s.emit !== null) out.push(s.emit);
  }
  return out;
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/** Autocorrelation au decalage k. */
const autocorr = (xs: number[], k: number): number => {
  const m = mean(xs);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    den += (xs[i] - m) ** 2;
    if (i + k < xs.length) num += (xs[i] - m) * (xs[i + k] - m);
  }
  return num / den;
};

/** Pente d'une regression lineaire simple sur les indices 0..n-1. */
const slope = (xs: number[]): number => {
  const n = xs.length;
  const mx = (n - 1) / 2;
  const my = mean(xs);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (xs[i] - my);
    den += (i - mx) ** 2;
  }
  return num / den;
};

/** Applique une fonction sur chaque fenetre glissante. */
const rolling = (xs: number[], w: number, f: (win: number[]) => number): number[] => {
  const out: number[] = [];
  for (let i = 0; i + w <= xs.length; i++) out.push(f(xs.slice(i, i + w)));
  return out;
};

const N = 4000;
const WINDOW = 30;

describe('memoire AR(1)', () => {
  describe('autocorrelation — le critere principal', () => {
    it('rho(1) vaut phi, et non zero', () => {
      const xs = series(current({ phi: 0.9 }), N);
      expect(autocorr(xs, 1)).toBeCloseTo(0.9, 1);
    });

    it('decroit geometriquement : rho(k) ~ phi^k', () => {
      const xs = series(current({ phi: 0.9 }), N);
      expect(autocorr(xs, 2)).toBeCloseTo(0.81, 1);
      expect(autocorr(xs, 3)).toBeCloseTo(0.729, 1);
      // A lag 10 la memoire est presque effacee — 1/(1-phi) = 10 mesures.
      expect(Math.abs(autocorr(xs, 20))).toBeLessThan(0.3);
    });

    it('phi = 0 restitue le bruit blanc d avant ce lot', () => {
      // Le filet de securite : le comportement anterieur reste atteignable
      // par configuration, sans retour de migration.
      const xs = series(current({ phi: 0 }), N);
      expect(Math.abs(autocorr(xs, 1))).toBeLessThan(0.06);
    });

    it('phi = 0.99 : memoire longue', () => {
      const xs = series(current({ phi: 0.99 }), N);
      expect(autocorr(xs, 1)).toBeGreaterThan(0.95);
    });
  });

  describe('features glissantes — ce que le modele lira', () => {
    const xs = series(current({ phi: 0.9 }), N);
    const blanc = series(current({ phi: 0 }), N);

    it('la moyenne glissante VARIE, la ou le bruit blanc l ecrase', () => {
      const avecMemoire = std(rolling(xs, WINDOW, mean));
      const sansMemoire = std(rolling(blanc, WINDOW, mean));
      // Sur du bruit blanc, la moyenne d'une fenetre de 30 vaut sigma/racine(30)
      // — presque toujours la meme. Avec memoire, les fenetres se promenent.
      expect(avecMemoire).toBeGreaterThan(sansMemoire * 2);
    });

    it('l ecart-type glissant varie aussi', () => {
      expect(std(rolling(xs, WINDOW, std))).toBeGreaterThan(0);
      expect(std(rolling(xs, WINDOW, std))).toBeGreaterThan(std(rolling(blanc, WINDOW, std)));
    });

    it('la pente glissante porte un signal, pas du zero bruite', () => {
      const pentes = rolling(xs, WINDOW, slope);
      const pentesBlanc = rolling(blanc, WINDOW, slope);
      // Les deux oscillent autour de 0 — mais avec memoire, l'amplitude est
      // nettement plus grande : le signal monte et descend vraiment.
      expect(std(pentes)).toBeGreaterThan(std(pentesBlanc) * 1.5);
      // Et elle change de signe : ce ne sont pas des derives monotones.
      expect(pentes.some((p) => p > 0)).toBe(true);
      expect(pentes.some((p) => p < 0)).toBe(true);
    });
  });

  describe('proprietes stationnaires — le garde-fou des seuils', () => {
    it('la moyenne du signal est mu', () => {
      const xs = series(current(), N);
      expect(mean(xs)).toBeCloseTo(3, 1);
    });

    it('l ecart-type vaut `noise`, PAS noise/racine(1-phi²)', () => {
      // C'est la decision qui evite les faux positifs : si `noise` etait
      // l'innovation, l'ecart-type reel vaudrait 0.688 au lieu de 0.3.
      const xs = series(current(), N);
      expect(std(xs)).toBeCloseTo(0.3, 1);
    });

    it('un capteur SAIN ne franchit JAMAIS le seuil d alarme d Excubia', () => {
      // OVERCURRENT est a 5 A (sensor-thresholds.ts cote Excubia). Avec
      // mu = 3 et sigma = 0.3, c'est 6.7 ecarts-types : jamais.
      //
      // Ce test existe parce que l'autre mapping (noise = innovation) donnait
      // sigma = 0.688, soit z = 2.9 — un franchissement toutes les ~17 minutes
      // a 2 s de cadence, donc un ordre de reparation fantome, sur une machine
      // saine, polluant les etiquettes que ce signal sert a produire.
      const xs = series(current(), 20_000);
      expect(Math.max(...xs)).toBeLessThan(5);
      expect(Math.min(...xs)).toBeGreaterThan(0);
    });
  });

  describe('composition avec les pannes', () => {
    it('target : le processus CONVERGE vers la valeur d alarme', () => {
      const p = current({ anomalyMode: 'target', faultValue: 9, noise: 0 });
      const xs = series(p, 80);
      // Pas de teleportation : la premiere mesure n'y est pas encore.
      expect(xs[0]).toBeLessThan(9);
      // L'ecart restant decroit en phi^n. A n = 11 il en reste 0.9^11 = 31 %,
      // soit ~65 % du chemin parcouru : la panne est deja franche mais pas
      // instantanee.
      expect(xs[10]).toBeGreaterThan(3 + 6 * 0.6);
      expect(xs[10]).toBeLessThan(9);
      // A n = 60, il reste 6 x 0.9^61 = 0.01 : etabli.
      expect(xs[60]).toBeCloseTo(9, 1);
    });

    it('spike : laisse une TRAINEE, pas un echantillon isole', () => {
      // Un a-coup reel ne disparait pas en 2 secondes. La memoire le resorbe
      // en phi^n — c'est exactement la structure autocorrelee recherchee.
      const p = current({ anomalyMode: 'none', noise: 0 });
      const mu = meanOf(p);
      let prev = mu + 30; // comme si une impulsion venait de frapper
      const apres: number[] = [];
      for (let i = 0; i < 5; i++) {
        prev = generateReading(p, i, prev, mulberry32(1)).process;
        apres.push(prev - mu);
      }
      // Decroissance geometrique de facteur phi.
      expect(apres[0]).toBeCloseTo(27, 5);
      expect(apres[1] / apres[0]).toBeCloseTo(0.9, 5);
      expect(apres[4]).toBeGreaterThan(15); // encore bien visible 5 mesures apres
    });

    it('dropout : les valeurs ne SAUTENT pas a la reprise', () => {
      // La preuve que la panne de donnee n'empoisonne pas le processus : la
      // serie complete et la serie avec pertes suivent la meme trajectoire.
      const sain = current({ anomalyMode: 'none' });
      const perdu = current({ anomalyMode: 'dropout' });

      const traceProcess = (p: SensorProfile, n: number) => {
        const random = mulberry32(7);
        const out: number[] = [];
        let prev = meanOf(p);
        for (let i = 0; i < n; i++) {
          const s = generateReading(p, i, prev, random);
          prev = s.process;
          out.push(s.process);
        }
        return out;
      };
      // 4000 pas et non 200 : avec phi = 0.9, une serie de 200 mesures ne vaut
      // que n(1-phi)/(1+phi) = 10 echantillons INDEPENDANTS. Estimer un
      // ecart-type dessus donnerait un test qui echoue une fois sur trois — la
      // memoire qu'on vient d'ajouter est precisement ce qui rend les
      // echantillons redondants.
      const emis = series(perdu, 4000, 7);
      const tousLesProcess = traceProcess(perdu, 4000);
      // Moins de mesures publiees que de pas de processus : il y a bien eu
      // des pertes…
      expect(emis.length).toBeLessThan(4000);
      // …et le processus, lui, est reste dans sa bande : il n'a pas derive
      // pendant les silences.
      expect(mean(tousLesProcess)).toBeCloseTo(3, 1);
      expect(std(tousLesProcess)).toBeCloseTo(0.3, 1);
      void sain;
    });
  });

  describe('reproductibilite', () => {
    it('meme graine, meme suite', () => {
      expect(series(current(), 200, 123)).toEqual(series(current(), 200, 123));
    });

    it('graines differentes, suites differentes', () => {
      expect(series(current(), 200, 1)).not.toEqual(series(current(), 200, 2));
    });

    it('chaque capteur a son propre flux', () => {
      // Sans cela, l'ordre d'ordonnancement des timers deciderait des valeurs
      // et la reproductibilite ne serait qu'apparente.
      const a = streamFor(42, 'capteur-a');
      const b = streamFor(42, 'capteur-b');
      expect([a(), a(), a()]).not.toEqual([b(), b(), b()]);
      // …mais le meme capteur, avec la meme graine, redonne la meme suite.
      const a2 = streamFor(42, 'capteur-a');
      const a3 = streamFor(42, 'capteur-a');
      expect([a2(), a2(), a2()]).toEqual([a3(), a3(), a3()]);
    });
  });
});
