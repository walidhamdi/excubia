/**
 * Formes renvoyees par `repair-orders.controller.ts` et les endpoints lus par
 * le detail d'un ordre. Tout est optionnel au-dela du noyau : les projections
 * different selon la route (`include` Prisma), et le mapper absorbe l'ecart.
 */
export interface RepairOrderMachineDto {
  readonly id: string;
  readonly name: string;
  readonly zone?: string | null;
  readonly brand?: string | null;
  readonly type?: string | null;
  readonly line?: string | null;
  readonly status?: string | null;
}

export interface RepairOrderUserDto {
  readonly id: string;
  readonly name: string;
  readonly role?: string | null;
  readonly zone?: string | null;
}

export interface DetectionDto {
  readonly id: string;
  readonly metric: string;
  readonly detectedEventType?: string | null;
  readonly windowStart?: string | null;
  readonly windowEnd?: string | null;
  readonly status?: string | null;
  readonly label?: string | null;
  readonly thresholds?: { readonly normalBelow: number; readonly alertAtOrAbove: number; readonly unit: string } | null;
}

export interface RepairOrderDto {
  readonly id: string;
  readonly machineId: string;
  readonly eventId?: string | null;
  readonly status: string;
  readonly priority: string;
  readonly description?: string | null;
  readonly errorCode?: string | null;
  readonly userId?: string | null;
  readonly report?: string | null;
  readonly reportImages?: readonly string[] | null;
  readonly reportAudio?: string | null;
  readonly actionTaken?: string | null;
  readonly rootCause?: string | null;
  readonly acceptedByUserId?: string | null;
  readonly acceptedAt?: string | null;
  readonly resolvedByUserId?: string | null;
  readonly resolvedAt?: string | null;
  readonly verifiedAt?: string | null;
  readonly closedAt?: string | null;
  readonly reopenedAt?: string | null;
  readonly reopenReason?: string | null;
  readonly createdAt: string;
  readonly updatedAt?: string | null;
  readonly verificationStatus?: string | null;
  readonly inconsistencyDetected?: boolean | null;
  readonly sensorSnapshot?: unknown;
  readonly feedbackType?: string | null;
  readonly feedbackSubcategory?: string | null;
  readonly machine?: RepairOrderMachineDto | null;
  readonly assignedTo?: RepairOrderUserDto | null;
  readonly detection?: DetectionDto | null;
}

/** `GET /repair-orders/grouped` — voir `grouped-orders.query.ts`. */
export interface OrderGroupDto {
  readonly machine: { readonly id: string; readonly name: string; readonly zone: string | null };
  readonly count: number;
  readonly highestPriority: string;
  readonly latestCreatedAt: string;
  readonly latestPreview: string | null;
  readonly latestErrorCode: string | null;
}

export interface GroupedOrdersPageDto {
  readonly groups: readonly OrderGroupDto[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalGroups: number;
  readonly totalOrders: number;
}

/** `GET /escalation/history/:ticketId` — `include: { level, user }`. */
export interface EscalationNotificationDto {
  readonly id: string;
  readonly levelId: string;
  readonly channel: string;
  readonly sentAt: string;
  readonly responded?: boolean | null;
  readonly respondedAt?: string | null;
  /** ALERT (niveau courant), REMINDER (rappel a un niveau inferieur), RELAUNCH (relance demandee). */
  readonly kind?: string | null;
  readonly attempt?: number | null;
  readonly level?: { readonly name: string; readonly level: number; readonly delayMinutes: number } | null;
  readonly user?: { readonly id: string; readonly name: string } | null;
}

/** `GET /knowledge?errorCode=` */
export interface KnowledgeEntryDto {
  readonly id: string;
  readonly errorCode: string;
  readonly machineType?: string | null;
  readonly brand?: string | null;
  readonly title: string;
  readonly symptoms?: readonly string[] | null;
  readonly causes?: readonly string[] | null;
  readonly solutions?: readonly string[] | null;
  readonly partsNeeded?: readonly string[] | null;
  readonly avgRepairTime?: number | null;
  readonly occurrences?: number | null;
  readonly validatedBy?: string | null;
}

/** `GET /machines/:id/fault-history` — projection deja aplatie par le serveur. */
export interface FaultHistoryItemDto {
  readonly id: string;
  readonly errorCode: string | null;
  readonly description: string | null;
  readonly priority: string;
  readonly status: string;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
  readonly minutesToResolve: number | null;
  readonly resolvedBy: string | null;
  readonly report: string | null;
  readonly actionTaken: string | null;
  readonly photos?: readonly string[] | null;
  readonly audio?: string | null;
}

/** Corps de `PUT /repair-orders/:id/resolve`, contrat structure (v2) uniquement. */
export interface ResolveRepairOrderBody {
  decision: 'TRUE_FAULT' | 'FALSE_ALARM';
  falseAlarmReason?: string;
  actionTaken?: string;
  faultType?: string;
  component?: string;
  rootCause?: string;
  comment?: string;
  photos?: string[];
  audioUrl?: string;
}
