/**
 * Vocabulaires fermes de la cloture d'intervention.
 *
 * Copie de `apps/excubia-server/src/common/vocabularies.ts` : le serveur REFUSE
 * (400) toute valeur hors liste. `Unknown` / `NotApplicable` ne sont pas
 * proposes quand le serveur les pose lui-meme (branche fausse alerte).
 */
export interface VocabularyOption {
  readonly value: string;
  readonly label: string;
}

export const DECISIONS = ['TRUE_FAULT', 'FALSE_ALARM'] as const;
export type Decision = (typeof DECISIONS)[number];

export const DECISION_OPTIONS: readonly VocabularyOption[] = [
  { value: 'TRUE_FAULT', label: 'Vraie panne' },
  { value: 'FALSE_ALARM', label: 'Fausse alerte' },
];

export const FALSE_ALARM_REASON_OPTIONS: readonly VocabularyOption[] = [
  { value: 'SensorIssue', label: 'Problème de capteur' },
  { value: 'MachineStopped', label: 'Machine à l’arrêt' },
  { value: 'EnvironmentNoise', label: 'Perturbation de l’environnement' },
  { value: 'Other', label: 'Autre' },
];

export const ACTION_TAKEN_OPTIONS: readonly VocabularyOption[] = [
  { value: 'ReplacePart', label: 'Remplacement de pièce' },
  { value: 'Repair', label: 'Réparation' },
  { value: 'Calibration', label: 'Calibrage' },
  { value: 'Cleaning', label: 'Nettoyage' },
  { value: 'Reset', label: 'Réinitialisation' },
  { value: 'Adjustment', label: 'Réglage' },
  { value: 'Other', label: 'Autre' },
];

export const FAULT_TYPE_OPTIONS: readonly VocabularyOption[] = [
  { value: 'BearingWear', label: 'Usure de roulement' },
  { value: 'OverCurrent', label: 'Surintensité' },
  { value: 'SensorFailure', label: 'Défaillance capteur' },
  { value: 'PacketLoss', label: 'Perte de données' },
  { value: 'Unknown', label: 'Je ne sais pas' },
];

export const COMPONENT_OPTIONS: readonly VocabularyOption[] = [
  { value: 'MotorBearing', label: 'Roulement moteur' },
  { value: 'Motor', label: 'Moteur' },
  { value: 'Applicator', label: 'Applicateur' },
  { value: 'Sensor', label: 'Capteur' },
  { value: 'Cable', label: 'Câble' },
  { value: 'Connector', label: 'Connecteur' },
  { value: 'Other', label: 'Autre' },
  { value: 'Unknown', label: 'Je ne sais pas' },
];

export const ROOT_CAUSE_OPTIONS: readonly VocabularyOption[] = [
  { value: 'Wear', label: 'Usure' },
  { value: 'MechanicalBlockage', label: 'Blocage mécanique' },
  { value: 'ElectricalFault', label: 'Défaut électrique' },
  { value: 'SensorFault', label: 'Défaut capteur' },
  { value: 'ConnectionFault', label: 'Défaut de connexion' },
  { value: 'Misadjustment', label: 'Déréglage' },
  { value: 'Unknown', label: 'Je ne sais pas' },
];

const ALL_OPTIONS = [
  ...ACTION_TAKEN_OPTIONS,
  ...FAULT_TYPE_OPTIONS,
  ...COMPONENT_OPTIONS,
  ...ROOT_CAUSE_OPTIONS,
  { value: 'NotApplicable', label: 'Sans objet' },
];

/** Libelle d'un code de vocabulaire ; valeur brute si inconnue (ligne historique). */
export const vocabularyLabel = (value: string | null | undefined): string =>
  value ? (ALL_OPTIONS.find((option) => option.value === value)?.label ?? value) : '—';
