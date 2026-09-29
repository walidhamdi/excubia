import type { LearningMode } from '@domain/machines/machine.model';

export type { LearningMode };

/** Ordre de progression d'une machine : observer, faire valider, puis alerter. */
export const LEARNING_MODES: readonly LearningMode[] = ['SHADOW', 'VALIDATION', 'ACTIVE'];

/** Ce que chaque mode fait concretement — affiche sous le selecteur. */
export const LEARNING_MODE_HINTS: Readonly<Record<LearningMode, string>> = {
  SHADOW: 'Observe seulement, aucune alerte.',
  VALIDATION: 'Alertes émises, soumises à validation.',
  ACTIVE: 'Seuils appliqués, escalade déclenchée.',
};

export interface SetLearningModeCommand {
  readonly machineId: string;
  readonly mode: LearningMode;
  /** Duree d'apprentissage ; ignoree par le serveur pour `ACTIVE`. */
  readonly durationDays: number | null;
}
