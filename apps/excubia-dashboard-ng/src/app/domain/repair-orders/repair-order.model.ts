import type { Decision } from './resolution.vocabulary';

export interface RepairOrderMachine {
  readonly id: string;
  readonly name: string;
  /** Libelle de zone (texte historique cote serveur), null si inconnu. */
  readonly zone: string | null;
  readonly brand: string | null;
  readonly type: string | null;
  readonly line: string | null;
  readonly status: string | null;
}

export interface RepairOrderPerson {
  readonly id: string;
  readonly name: string;
  readonly role: string | null;
}

/** Point d'une courbe capteur, `at` en ms epoch (instant de MESURE). */
export interface SeriesPoint {
  readonly at: number;
  readonly value: number;
}

export interface SnapshotSeries {
  readonly sensorType: string;
  readonly points: readonly SeriesPoint[];
}

/** Releves captures a la creation automatique de l'ordre (30 derniers evenements). */
export interface SensorSnapshot {
  readonly triggerType: string | null;
  /** ISO. */
  readonly triggerAt: string | null;
  readonly peakCurrent: number | null;
  readonly peakVibration: number | null;
  readonly referenceCurrent: number | null;
  readonly referenceVibration: number | null;
  /** Une serie par type de capteur porteur d'une valeur numerique. */
  readonly series: readonly SnapshotSeries[];
}

/** Contexte de detection (fenetre d'apprentissage) joint par `GET /repair-orders/:id`. */
export interface OrderDetection {
  readonly metric: string;
  readonly windowStart: string | null;
  readonly windowEnd: string | null;
  readonly label: string | null;
  readonly normalBelow: number | null;
  readonly alertAtOrAbove: number | null;
  readonly unit: string;
}

/**
 * Ordre de reparation.
 *
 * Champs toujours presents (null plutot qu'absents) : la liste, le detail et
 * « Mon activite » lisent le meme modele quelle que soit la projection
 * serveur. `machineName` / `assigneeName` sont aplatis pour le tri de p-table.
 */
export interface RepairOrder {
  readonly id: string;
  readonly machineId: string;
  readonly machine: RepairOrderMachine | null;
  readonly machineName: string;
  readonly zone: string | null;
  readonly status: string;
  readonly priority: string;
  /** 0 (LOW) … 3 (CRITICAL) ; -1 si inconnue. Sert au tri. */
  readonly priorityRank: number;
  readonly description: string | null;
  readonly errorCode: string | null;
  readonly assignee: RepairOrderPerson | null;
  readonly assigneeName: string;
  readonly acceptedById: string | null;
  readonly resolvedById: string | null;
  /** ISO. */
  readonly createdAt: string;
  readonly acceptedAt: string | null;
  readonly resolvedAt: string | null;
  readonly verifiedAt: string | null;
  readonly closedAt: string | null;
  readonly reopenedAt: string | null;
  readonly reopenReason: string | null;
  readonly verificationStatus: string | null;
  readonly inconsistencyDetected: boolean;
  readonly report: string | null;
  readonly photos: readonly string[];
  readonly audioUrl: string | null;
  readonly actionTaken: string | null;
  readonly rootCause: string | null;
  readonly component: string | null;
  readonly feedbackType: string | null;
  readonly sensorSnapshot: SensorSnapshot | null;
  readonly detection: OrderDetection | null;
}

export interface OrderGroup {
  readonly machineId: string;
  readonly machineName: string;
  readonly zone: string | null;
  readonly count: number;
  readonly highestPriority: string;
  readonly latestCreatedAt: string;
  readonly latestPreview: string | null;
  readonly latestErrorCode: string | null;
}

export interface GroupedOrdersPage {
  readonly groups: readonly OrderGroup[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalGroups: number;
  readonly totalOrders: number;
}

export interface GroupedOrdersQuery {
  readonly page: number;
  readonly pageSize: number;
  readonly status: string | null;
  readonly priority: string | null;
  readonly search: string;
}

export interface EscalationNotice {
  readonly id: string;
  readonly levelNumber: number | null;
  readonly levelName: string;
  readonly kind: 'ALERT' | 'REMINDER' | 'RELAUNCH';
  /** Numero de l'alerte de ce niveau (1 = premiere). */
  readonly attempt: number;
  readonly channel: string;
  readonly recipientName: string | null;
  /** ISO. */
  readonly sentAt: string;
  readonly respondedAt: string | null;
}

export interface KnowledgeSuggestion {
  readonly id: string;
  readonly errorCode: string;
  readonly machineType: string | null;
  readonly brand: string | null;
  readonly title: string;
  readonly symptoms: readonly string[];
  readonly causes: readonly string[];
  readonly solutions: readonly string[];
  readonly partsNeeded: readonly string[];
  /** Minutes. */
  readonly avgRepairMinutes: number | null;
  readonly occurrences: number;
  readonly validatedBy: string | null;
}

/** Intervention anterieure sur la meme machine. */
export interface PreviousFix {
  readonly id: string;
  readonly errorCode: string | null;
  readonly status: string;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
  readonly minutesToResolve: number | null;
  readonly resolvedBy: string | null;
  readonly report: string | null;
  readonly actionTaken: string | null;
  readonly photos: readonly string[];
  readonly audioUrl: string | null;
}

/** Cloture structuree (contrat v2) : une branche par decision, rien d'autre. */
export type ResolveCommand =
  | {
      readonly decision: Extract<Decision, 'TRUE_FAULT'>;
      readonly actionTaken: string;
      readonly faultType: string;
      readonly component: string | null;
      readonly rootCause: string | null;
      readonly comment: string;
    }
  | {
      readonly decision: Extract<Decision, 'FALSE_ALARM'>;
      readonly falseAlarmReason: string;
      readonly comment: string;
    };

/** Durees d'une intervention, en SECONDES (null tant que la borne manque). */
export interface OrderDurations {
  /** Creation -> prise en charge. */
  readonly waitSeconds: number | null;
  /** Prise en charge -> resolution. */
  readonly repairSeconds: number | null;
  /** Creation -> resolution. */
  readonly totalSeconds: number | null;
}
