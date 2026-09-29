/** Fiche de la base de connaissances : un code erreur, ses causes et ses remedes. */
export interface KnowledgeEntry {
  readonly id: string;
  /** Null : fiche plateforme (creee par un SUPER_ADMIN sans societe). */
  readonly companyId: string | null;
  readonly errorCode: string;
  readonly title: string;
  readonly brand: string | null;
  readonly machineType: string | null;
  readonly symptoms: readonly string[];
  readonly causes: readonly string[];
  readonly solutions: readonly string[];
  readonly partsNeeded: readonly string[];
  /** Minutes. */
  readonly avgRepairTime: number | null;
  readonly occurrences: number;
  readonly validatedBy: string | null;
  readonly lastValidatedAt: string | null;
  readonly updatedAt: string;
}

/** Filtres transmis au serveur (egalite stricte cote Prisma). */
export interface KnowledgeFilters {
  readonly brand: string | null;
  readonly errorCode: string | null;
  readonly machineType: string | null;
}

export const EMPTY_KNOWLEDGE_FILTERS: KnowledgeFilters = { brand: null, errorCode: null, machineType: null };

/** Valeurs proposees par les listes de filtres. */
export interface KnowledgeFilterOptions {
  readonly brands: readonly string[];
  readonly machineTypes: readonly string[];
}

/** Contenu editable d'une fiche — creation comme modification. */
export interface KnowledgeDraft {
  readonly errorCode: string;
  readonly title: string;
  readonly brand: string | null;
  readonly machineType: string | null;
  readonly symptoms: readonly string[];
  readonly causes: readonly string[];
  readonly solutions: readonly string[];
  readonly partsNeeded: readonly string[];
  readonly avgRepairTime: number | null;
}

export interface KnowledgeIntervention {
  readonly id: string;
  readonly createdAt: string;
  /** Minutes entre creation et resolution ; null si inconnu. */
  readonly durationMinutes: number | null;
  readonly technicianName: string | null;
  readonly machineName: string | null;
  readonly action: string;
  readonly report: string | null;
  readonly images: readonly string[];
  readonly audio: string | null;
  readonly hasSnapshot: boolean;
  readonly verified: boolean;
}

export interface KnowledgeActionStat {
  readonly action: string;
  readonly count: number;
  readonly avgDuration: number | null;
  readonly technicians: readonly string[];
}

export interface KnowledgeInterventions {
  readonly interventions: readonly KnowledgeIntervention[];
  readonly actionSummary: readonly KnowledgeActionStat[];
  readonly total: number;
}
