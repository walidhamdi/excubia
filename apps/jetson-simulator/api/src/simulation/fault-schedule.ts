/**
 * Planification d'une panne — quand un capteur sain devient defaillant.
 *
 * Fonction PURE : l'instant est injecte, rien n'est stocke. L'etat courant se
 * DEDUIT de l'horloge et de l'instant d'armement, plutot que d'etre ecrit
 * quelque part par un minuteur. Un etat stocke devrait etre remis a jour par
 * quelqu'un ; s'il rate un tour (processus redemarre, timer perdu), il ment.
 * Un calcul, non.
 *
 * Ligne du temps depuis l'armement :
 *
 *   0 ──────── faultAfterSec ──────── +durationSec ────────►
 *   │   PENDING (sain)        │   FAULTED    │   HEALTHY
 *
 * Avec `repeatSec`, tout ce qui suit `faultAfterSec` se repete a cette
 * periode : panne pendant `durationSec`, sain le reste du cycle.
 */

export type FaultPhase =
  /** Aucune panne programmee, ou cycle termine. */
  | 'healthy'
  /** Armee, en attente du declenchement. */
  | 'pending'
  /** Panne en cours. */
  | 'faulted';

export interface FaultPlan {
  /** Instant d'armement. Null = pas de panne programmee : le capteur est sain. */
  readonly faultArmedAt: Date | string | null;
  readonly faultAfterSec: number;
  /** Null / 0 = jusqu'a reinitialisation manuelle. */
  readonly faultDurationSec: number | null;
  /** Null / 0 = panne unique. */
  readonly faultRepeatSec: number | null;
}

/**
 * Bornes de l'episode EN COURS — la verite terrain d'une panne injectee.
 *
 * POURQUOI CALCULEES ET NON OBSERVEES. Le runner detecte la bascule a un tick,
 * donc jusqu'a `publishIntervalMs` (2 s) apres l'instant reel. Cet instant, lui,
 * est exact : il se deduit du plan. Enregistrer le tick observe introduirait 0 a
 * 2 s de flou dans une reference qui n'a aucune raison d'en avoir — et c'est
 * cette reference qui decidera, plus tard, quelles fenetres capteurs sont
 * etiquetees « panne ».
 *
 * POURQUOI EN MILLISECONDES ET NON EN `Date`. Un `Date` est mutable : un
 * appelant pourrait modifier celui qu'on lui rend, dans un objet pourtant
 * declare `readonly`. Des nombres rendent chaque membre immuable par nature,
 * restent coherents avec `secondsLeft`, et se serialisent sans ambiguite.
 */
export interface FaultEpisodeBounds {
  /** Instant EXACT du declenchement de CET episode, en ms epoch. */
  readonly startedAtMs: number;
  /** Fin prevue. Null = panne sans fin previsible (jusqu'a reinitialisation). */
  readonly plannedEndAtMs: number | null;
  /** Rang de la repetition. 0 pour une panne unique. */
  readonly cycleIndex: number;
}

export interface FaultState {
  readonly phase: FaultPhase;
  /**
   * Secondes restantes dans la phase courante — le compte a rebours affiche.
   * Null quand la phase n'a pas de fin previsible (panne sans duree, ou capteur
   * sain sans repetition programmee).
   */
  readonly secondsLeft: number | null;
  /**
   * Bornes de l'episode courant. Present SI ET SEULEMENT SI `phase` vaut
   * `faulted` — il n'y a pas d'episode a decrire autrement.
   *
   * OPTIONNEL, ET NON `| null`. Une propriete absente est ignoree par
   * `toEqual`, une propriete a `null` ne l'est pas : avec `null` il aurait fallu
   * l'ajouter aux NEUF points de retour et reecrire les huit assertions exactes
   * du spec. Absente, seules les branches `faulted` changent. Elle disparait
   * aussi de la serialisation JSON, si bien que l'UI ne recoit rien de plus pour
   * les capteurs sains — le cas courant.
   */
  readonly episode?: FaultEpisodeBounds;
}

const HEALTHY: FaultState = { phase: 'healthy', secondsLeft: null };

/** Etat de la panne a l'instant `now`. */
export const faultStateAt = (plan: FaultPlan, now: number = Date.now()): FaultState => {
  if (!plan.faultArmedAt) return HEALTHY;

  const armedAt = new Date(plan.faultArmedAt).getTime();
  if (Number.isNaN(armedAt)) return HEALTHY;

  const elapsed = (now - armedAt) / 1000;
  const after = Math.max(0, plan.faultAfterSec ?? 0);
  /**
   * Instant du PREMIER declenchement, en ms epoch.
   *
   * Calcule ici une seule fois : les bornes d'episode ne sont pas une regle de
   * plus, ce sont les memes grandeurs (`armedAt`, `after`, `duration`, `repeat`,
   * `sinceTrigger`) poussees d'un cran. Une fonction `episodeBoundsAt` separee
   * aurait re-derive les cinq, et deux fonctions auraient du rester d'accord
   * pour toujours — y compris sur les cas limites.
   */
  const triggeredAtMs = armedAt + after * 1000;

  // Avant le declenchement : sain, avec le decompte jusqu'a la panne.
  if (elapsed < after) {
    return { phase: 'pending', secondsLeft: Math.ceil(after - elapsed) };
  }

  const duration = plan.faultDurationSec && plan.faultDurationSec > 0 ? plan.faultDurationSec : null;
  const repeat = plan.faultRepeatSec && plan.faultRepeatSec > 0 ? plan.faultRepeatSec : null;
  const sinceTrigger = elapsed - after;

  // Panne sans duree : elle dure jusqu'a reinitialisation. La repetition n'a
  // alors aucun sens — il n'y a pas de retour au sain a repeter.
  if (duration === null) {
    return {
      phase: 'faulted',
      secondsLeft: null,
      episode: { startedAtMs: triggeredAtMs, plannedEndAtMs: null, cycleIndex: 0 },
    };
  }

  if (repeat === null) {
    return sinceTrigger < duration
      ? {
          phase: 'faulted',
          secondsLeft: Math.ceil(duration - sinceTrigger),
          episode: {
            startedAtMs: triggeredAtMs,
            plannedEndAtMs: triggeredAtMs + duration * 1000,
            cycleIndex: 0,
          },
        }
      : HEALTHY;
  }

  // Cycle : `duration` secondes en panne, puis sain jusqu'a la fin de la
  // periode. Une duree superieure ou egale a la periode ne laisserait aucune
  // fenetre saine — c'est une panne permanente, on le dit ainsi.
  //
  // UN SEUL episode continu, donc : `cycleIndex` reste a 0 et il n'y a pas de
  // fin prevue. Le decouper en cycles colles decrirait des frontieres que le
  // signal ne franchit jamais.
  if (duration >= repeat) {
    return {
      phase: 'faulted',
      secondsLeft: null,
      episode: { startedAtMs: triggeredAtMs, plannedEndAtMs: null, cycleIndex: 0 },
    };
  }

  const positionInCycle = sinceTrigger % repeat;
  if (positionInCycle >= duration) {
    return { phase: 'pending', secondsLeft: Math.ceil(repeat - positionInCycle) };
  }

  // Chaque repetition est un episode DISTINCT : meme plan, mais une fenetre
  // capteurs qui lui est propre. Les confondre melangerait des mesures separees
  // par des minutes de fonctionnement normal.
  const cycleIndex = Math.floor(sinceTrigger / repeat);
  const startedAtMs = triggeredAtMs + cycleIndex * repeat * 1000;
  return {
    phase: 'faulted',
    secondsLeft: Math.ceil(duration - positionInCycle),
    episode: { startedAtMs, plannedEndAtMs: startedAtMs + duration * 1000, cycleIndex },
  };
};

/** Raccourci : la panne doit-elle etre appliquee maintenant ? */
export const isFaulted = (plan: FaultPlan, now: number = Date.now()): boolean =>
  faultStateAt(plan, now).phase === 'faulted';
