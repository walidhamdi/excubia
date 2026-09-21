import { gaussian } from './random';

export type AnomalyMode = 'none' | 'spike' | 'drift' | 'dropout' | 'target';

export interface SensorProfile {
  readonly baselineMin: number;
  readonly baselineMax: number;
  /**
   * Ecart-type STATIONNAIRE du signal — pas l'echelle de l'innovation.
   *
   * La distinction n'est pas academique. Un AR(1) d'innovation s a un
   * ecart-type stationnaire s/racine(1-phi²), soit 2,29 fois s a phi=0.9.
   * Prendre `noise` pour l'innovation donnerait, sur le courant
   * (mu=3 A, noise=0.3), un ecart-type reel de 0.688 — et le seuil
   * OVERCURRENT d'Excubia (5 A) serait franchi par 0,19 % des mesures, soit
   * un ordre de reparation fantome toutes les ~17 minutes sur une machine
   * saine. Exactement le genre de bruit qui polluerait les etiquettes que ce
   * signal sert a produire.
   *
   * En traitant `noise` comme l'ecart-type stationnaire, la bande
   * [baselineMin, baselineMax] redevient ce qu'elle pretend etre : la plage
   * reellement occupee par le capteur.
   */
  readonly noise: number;
  /**
   * Coefficient de MEMOIRE de l'AR(1), dans [0, 0.99].
   *
   * 0    = sans memoire — le comportement d'avant ce lot, conserve comme
   *        filet de securite.
   * 0.9  = une perturbation met environ 1/(1-phi) = 10 mesures a s'effacer.
   *
   * C'est ce parametre qui donne au signal une autocorrelation : sans lui les
   * fenetres glissantes (moyenne, ecart-type, pente) s'ecrasent sur des
   * constantes et un modele n'a rien a apprendre.
   */
  readonly phi?: number;
  readonly anomalyMode: AnomalyMode;
  readonly anomalyFactor: number;
  /** Valeur visee en mode `target`. Null = repli sur baselineMax x facteur. */
  readonly faultValue?: number | null;
}

/**
 * Une mesure : ce qu'on PUBLIE, et la valeur VRAIE du processus.
 *
 * ═══ LA REGLE DE COMPOSITION DES PANNES, RENDUE STRUCTURELLE ═══
 *
 * Deux natures de panne, qui ne touchent pas la meme chose :
 *
 *   PANNE MACHINE (spike, drift, target) — l'actif va reellement mal. On
 *   deplace le PROCESSUS. Les mesures fautives sont de vraies valeurs AR(1),
 *   elles alimentent la memoire, et la fin de fenetre laisse le signal revenir
 *   tout seul a sa moyenne. La memoire reflete correctement l'etat de la
 *   machine.
 *
 *   PANNE DONNEE (dropout) — la mesure n'est pas fiable, la machine va peut-
 *   etre tres bien. On corrompt l'EMISSION seulement. Le processus vrai
 *   continue de tourner dessous, si bien qu'a la reprise les valeurs sont
 *   justes — elles n'ont pas « saute ».
 *
 * Ces deux champs sont ce qui rend l'erreur impossible plutot qu'evitee : un
 * mode donnee n'a aucun moyen d'ecrire dans `process`, donc aucun moyen
 * d'empoisonner la memoire.
 */
export interface Sample {
  /** Ce qu'on publie. `null` = rien (le capteur se tait). */
  readonly emit: number | null;
  /** La valeur VRAIE du processus. Alimente `prev`, TOUJOURS — meme si `emit` est null. */
  readonly process: number;
}

const DEFAULT_PHI = 0.9;

/** Moyenne de retour du processus : le centre de la bande nominale. */
export const meanOf = (profile: SensorProfile): number =>
  (profile.baselineMin + profile.baselineMax) / 2;

/**
 * Genere une mesure — AR(1) a retour a la moyenne.
 *
 *     next = mu + phi x (prev - mu) + sigma x epsilon
 *
 * Fonction PURE : l'alea, le temps ET la memoire sont injectes. C'est ce qui
 * la rend testable — un generateur qui garderait son etat en interne ne
 * pourrait s'affirmer que par « ca a l'air correct ».
 *
 * AVANT ce lot, chaque mesure etait tiree independamment :
 *
 *     base = baselineMin + random() x span      <- tirage UNIFORME plein span
 *     next = base + bruit
 *
 * Ce n'etait pas « une baseline plus du bruit » : pour le courant (2-4 A) ce
 * seul tirage portait 91 % de la variance (span²/12 = 0.333 contre 0.03 pour
 * le terme de bruit). Du bruit blanc pur, autocorrelation nulle par
 * construction — et donc des fenetres glissantes constantes.
 *
 * @param prev derniere valeur VRAIE du processus ; initialiser a `meanOf()`
 * @param tick rang de la mesure DEPUIS LE DEBUT DE LA PANNE, pour la derive
 */
export const generateReading = (
  profile: SensorProfile,
  tick: number,
  prev: number,
  random: () => number = Math.random,
): Sample => {
  const span = profile.baselineMax - profile.baselineMin;
  const phi = Math.min(Math.max(profile.phi ?? DEFAULT_PHI, 0), 0.99);
  // Innovation DERIVEE de l'ecart-type stationnaire voulu — voir `noise`.
  const sigma = profile.noise * Math.sqrt(1 - phi * phi);

  // mu peut BOUGER : c'est ainsi qu'une panne machine se compose avec la
  // memoire. Le processus converge vers le nouveau mu en ~1/(1-phi) mesures,
  // puis revient de lui-meme quand mu revient.
  let mu = meanOf(profile);
  // Une impulsion s'ajoute a la VALEUR, pas a mu — voir `spike`.
  let impulse = 0;
  let emitted = true;

  switch (profile.anomalyMode) {
    case 'none':
      break;

    // A-COUP : impulsion sur la valeur, ~1 mesure sur 10.
    //
    // POURQUOI PAS UN DECALAGE DE mu. Un mu deplace UN SEUL tick est ecrase
    // par le retour a la moyenne : next = mu.f + phi(prev - mu.f) donne, avec
    // prev ~ mu, environ mu(f(1-phi) + phi) = 1.2 mu a f=3, phi=0.9. Un pic
    // de 20 % au lieu de 300 % — l'anomalie disparaitrait dans le bruit.
    // L'impulsion, elle, porte la valeur a mu x f, puis `prev` la fait
    // decroitre en phi^n : un a-coup reel laisse une trainee d'une dizaine de
    // mesures, ce qui est plus juste physiquement qu'un echantillon isole.
    case 'spike':
      if (random() < 0.1) impulse = mu * (profile.anomalyFactor - 1);
      break;

    // DERIVE : mu s'eloigne progressivement. Le processus suit sans a-coup, et
    // revient tout seul en fin de fenetre.
    case 'drift':
      mu += (span * profile.anomalyFactor * tick) / 100;
      break;

    // PERTE DE PAQUET — panne de DONNEE. Le processus tourne dessous et `prev`
    // avance : a la reprise, les valeurs sont justes, elles n'ont pas saute.
    case 'dropout':
      if (random() < 0.33) emitted = false;
      break;

    // DECALAGE DE NIVEAU FRANC : mu devient la valeur d'alarme, le processus y
    // converge. Contrairement a avant, la valeur n'y est pas TELEPORTEE au
    // premier tick — elle met ~10 mesures a s'etablir, ce qui est le
    // comportement d'une vraie derive rapide.
    case 'target':
      mu = profile.faultValue ?? profile.baselineMax * profile.anomalyFactor;
      break;
  }

  const next = mu + phi * (prev - mu) + sigma * gaussian(random) + impulse;
  return { emit: emitted ? next : null, process: next };
};
