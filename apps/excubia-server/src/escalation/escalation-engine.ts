/**
 * Le pas de l'echelle d'escalade — PUR, sans base ni horloge.
 *
 * L'echelle est sequentielle : un ordre est a UN niveau, a UNE tentative, et
 * attend UNE echeance. Quand l'echeance passe sans reponse :
 *   - il reste des tentatives a ce niveau → on realerte ce niveau ;
 *   - sinon on passe au niveau suivant (tentative 1) ;
 *   - sinon l'echelle est epuisee.
 * Chaque alerte d'un niveau `remindPrevious` relance aussi les niveaux
 * inferieurs (« toujours sans reponse »).
 *
 * Isole ici pour que les regles de progression se testent sans base : c'est
 * la partie qui decide qui est reveille a 3 h du matin.
 */

export interface LadderLevel {
  id: string;
  level: number;
  name: string;
  delayMinutes: number;
  maxAttempts: number;
  remindPrevious: boolean;
  userIds: string[];
}

export interface LadderState {
  /** Rang dans l'echelle ordonnee (1 = premier niveau). Null = pas commence. */
  levelIndex: number | null;
  attempt: number;
  nextAt: Date | null;
}

export type LadderStep =
  | { action: 'wait' }
  | { action: 'none' }
  | { action: 'exhaust'; levelIndex: number }
  | {
      action: 'alert';
      levelIndex: number;
      attempt: number;
      level: LadderLevel;
      nextAt: Date;
      /** Destinataires de l'alerte (niveau courant, refus exclus). */
      alertUserIds: string[];
      /** Rappels aux niveaux inferieurs, par niveau. */
      reminders: { level: LadderLevel; userIds: string[] }[];
    };

export interface StepOptions {
  /** Ignore l'echeance (refus de tous, demarrage). */
  force?: boolean;
  /** Saute les tentatives restantes du niveau courant. */
  skipToNextLevel?: boolean;
  /** Ceux qui ont dit « je ne peux pas » : ni realertes, ni relances. */
  declinedUserIds?: ReadonlySet<string>;
}

const MINUTE = 60_000;

/** L'ordre de l'echelle : rang, puis creation (deux niveaux au meme rang existent). */
export function orderLevels<T extends { level: number; createdAt: Date }>(
  levels: readonly T[],
): T[] {
  return [...levels].sort(
    (a, b) =>
      a.level - b.level || a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

export function nextStep(
  state: LadderState,
  levels: readonly LadderLevel[],
  now: Date,
  opts: StepOptions = {},
): LadderStep {
  if (levels.length === 0) return { action: 'none' };

  if (state.levelIndex === null) return alert(1, 1, levels, now, opts);

  if (!opts.force && state.nextAt && now.getTime() < state.nextAt.getTime()) {
    return { action: 'wait' };
  }

  // Une regle raccourcie en cours de route : on reste sur son dernier niveau.
  const index = Math.min(state.levelIndex, levels.length);
  const current = levels[index - 1];

  if (
    !opts.skipToNextLevel &&
    state.attempt < Math.max(1, current.maxAttempts)
  ) {
    return alert(index, state.attempt + 1, levels, now, opts);
  }
  if (index < levels.length) return alert(index + 1, 1, levels, now, opts);
  return { action: 'exhaust', levelIndex: index };
}

function alert(
  levelIndex: number,
  attempt: number,
  levels: readonly LadderLevel[],
  now: Date,
  opts: StepOptions,
): LadderStep {
  const level = levels[levelIndex - 1];
  const declined = opts.declinedUserIds ?? new Set<string>();
  const alertUserIds = unique(level.userIds).filter((u) => !declined.has(u));
  const already = new Set(alertUserIds);

  const reminders: { level: LadderLevel; userIds: string[] }[] = [];
  if (level.remindPrevious) {
    for (const lower of levels.slice(0, levelIndex - 1)) {
      const userIds = unique(lower.userIds).filter(
        (u) => !declined.has(u) && !already.has(u),
      );
      userIds.forEach((u) => already.add(u));
      if (userIds.length) reminders.push({ level: lower, userIds });
    }
  }

  return {
    action: 'alert',
    levelIndex,
    attempt,
    level,
    nextAt: new Date(now.getTime() + Math.max(0, level.delayMinutes) * MINUTE),
    alertUserIds,
    reminders,
  };
}

const unique = (ids: readonly string[]) => [...new Set(ids)];
