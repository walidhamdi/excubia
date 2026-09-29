/** Fiche `KnowledgeBase` telle que Prisma la renvoie. */
export interface KnowledgeEntryDto {
  readonly id: string;
  readonly companyId: string | null;
  readonly errorCode: string;
  readonly machineType: string | null;
  readonly brand: string | null;
  readonly title: string;
  readonly symptoms: readonly string[] | null;
  readonly causes: readonly string[] | null;
  readonly solutions: readonly string[] | null;
  readonly avgRepairTime: number | null;
  readonly occurrences: number;
  readonly partsNeeded: readonly string[] | null;
  readonly validatedBy: string | null;
  readonly lastValidatedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** `GET /knowledge/machines` — valeurs distinctes pour les filtres. */
export interface KnowledgeMachineDto {
  readonly machineType: string | null;
  readonly brand: string | null;
}

/** Ordre de reparation resolu, tel qu'embarque dans `GET /knowledge/:id/interventions`. */
export interface KnowledgeInterventionDto {
  readonly id: string;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly report: string | null;
  readonly reportImages: readonly string[] | null;
  readonly reportAudio: string | null;
  readonly actionTaken?: string | null;
  readonly resolutionAction?: string | null;
  readonly verificationStatus: string | null;
  readonly sensorSnapshot: unknown;
  readonly machine?: { readonly id: string; readonly name: string } | null;
  readonly assignedTo?: { readonly id: string; readonly name: string } | null;
}

export interface KnowledgeActionStatDto {
  readonly action: string;
  readonly count: number;
  readonly avgDuration: number | null;
  readonly technicians: readonly string[];
}

export interface KnowledgeInterventionsDto {
  readonly interventions: readonly KnowledgeInterventionDto[];
  readonly actionSummary: readonly KnowledgeActionStatDto[];
  readonly total: number;
}
