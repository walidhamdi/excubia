import type { LearningMode } from '@domain/machines/machine.model';

export type { LearningMode };

/**
 * Modes proposes a l'ecran : observer, puis alerter. `VALIDATION` existe cote
 * serveur mais s'y comporte comme `ACTIVE` ; on ne le propose plus.
 */
export const LEARNING_MODES = ['SHADOW', 'ACTIVE'] as const satisfies readonly LearningMode[];

/** Ce que chaque mode fait concretement — affiche sous le selecteur. */
export const LEARNING_MODE_HINTS: Readonly<Record<(typeof LEARNING_MODES)[number], string>> = {
  SHADOW: 'Observe seulement, aucune alerte.',
  ACTIVE: 'Seuils appliqués, escalade déclenchée.',
};

export interface SetLearningModeCommand {
  readonly machineId: string;
  readonly mode: LearningMode;
  /** Duree d'apprentissage ; ignoree par le serveur pour `ACTIVE`. */
  readonly durationDays: number | null;
}
