/**
 * Demandes de validation posees aux techniciens.
 *
 * Les vocabulaires ci-dessous sont la copie d'affichage des listes fermees du
 * serveur (`answerSchema`, `ANSWERS`) : une valeur hors liste y est refusee
 * en 400, le serveur fait foi.
 */
export type ValidationKind = 'FAULT_REAL' | 'STOP_REASON';
export type ValidationStatus = 'PENDING' | 'ANSWERED' | 'EXPIRED';

export const VALIDATION_KIND_LABELS: Readonly<Record<string, string>> = {
  FAULT_REAL: 'Panne réelle ?',
  STOP_REASON: "Motif d'arrêt",
};

export const VALIDATION_LABELS = [
  { value: 'REAL_FAULT', label: 'Panne réelle', severity: 'danger' },
  { value: 'FALSE_ALARM', label: 'Fausse alarme', severity: 'success' },
  { value: 'PLANNED_MAINTENANCE', label: 'Maintenance planifiée', severity: 'info' },
] as const;

export type ValidationLabel = (typeof VALIDATION_LABELS)[number]['value'];

export const FAULT_TYPES = [
  { value: 'BearingWear', label: 'Usure roulement' },
  { value: 'OverCurrent', label: 'Surintensité' },
  { value: 'SensorFailure', label: 'Capteur défaillant' },
  { value: 'PacketLoss', label: 'Perte de paquets' },
] as const;

export type FaultType = (typeof FAULT_TYPES)[number]['value'];

export const STOP_ANSWERS = [
  { value: 'BREAKDOWN', label: 'Panne' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'SHIFT_END', label: 'Fin de poste' },
  { value: 'OTHER', label: 'Autre' },
] as const;

export type StopAnswer = (typeof STOP_ANSWERS)[number]['value'];

export interface ValidationRequest {
  readonly id: string;
  readonly kind: ValidationKind | string;
  readonly status: ValidationStatus | string;
  readonly metric: string;
  readonly windowStart: string;
  /** Null tant que l'episode est en cours. */
  readonly windowEnd: string | null;
  readonly createdAt: string;
  readonly machineId: string | null;
  readonly machineName: string;
  /** Reponse lisible (« Panne réelle — Usure roulement »), null si pas de reponse. */
  readonly answerText: string | null;
  readonly comment: string | null;
  readonly answeredAt: string | null;
  readonly answeredByName: string | null;
  /**
   * Destinataires. Null quand la projection ne les porte pas (ma file) —
   * distinct d'une liste vide.
   */
  readonly targetUserIds: readonly string[] | null;
}

/** Reponse : `label` (+ `faultType`) pour FAULT_REAL, `answer` pour STOP_REASON. */
export type AnswerCommand =
  | {
      readonly kind: 'FAULT_REAL';
      readonly label: ValidationLabel;
      readonly faultType: FaultType | null;
      readonly comment: string;
    }
  | { readonly kind: 'STOP_REASON'; readonly answer: StopAnswer; readonly comment: string };

export type ValidationTab = ValidationStatus | 'ALL';
