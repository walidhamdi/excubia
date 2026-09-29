import type {
  KnowledgeEntryDto,
  KnowledgeInterventionDto,
  KnowledgeInterventionsDto,
  KnowledgeMachineDto,
} from './knowledge.dto';
import type {
  KnowledgeDraft,
  KnowledgeEntry,
  KnowledgeFilterOptions,
  KnowledgeIntervention,
  KnowledgeInterventions,
} from './knowledge.model';

export const toKnowledgeEntry = (dto: KnowledgeEntryDto): KnowledgeEntry => ({
  id: dto.id,
  companyId: dto.companyId,
  errorCode: dto.errorCode,
  title: dto.title,
  brand: dto.brand || null,
  machineType: dto.machineType || null,
  symptoms: dto.symptoms ?? [],
  causes: dto.causes ?? [],
  solutions: dto.solutions ?? [],
  partsNeeded: dto.partsNeeded ?? [],
  avgRepairTime: dto.avgRepairTime,
  occurrences: dto.occurrences ?? 0,
  validatedBy: dto.validatedBy,
  lastValidatedAt: dto.lastValidatedAt,
  updatedAt: dto.updatedAt,
});

const distinctSorted = (values: readonly (string | null)[]): string[] =>
  [...new Set(values.filter((value): value is string => !!value?.trim()))].sort((a, b) => a.localeCompare(b, 'fr'));

export const toFilterOptions = (dtos: readonly KnowledgeMachineDto[]): KnowledgeFilterOptions => ({
  brands: distinctSorted(dtos.map((dto) => dto.brand)),
  machineTypes: distinctSorted(dtos.map((dto) => dto.machineType)),
});

const cleanList = (values: readonly string[]): string[] => values.map((value) => value.trim()).filter(Boolean);

/**
 * Corps de `POST /knowledge` et `PUT /knowledge/:id` : EXACTEMENT les champs du
 * schema Joi (`unknown(false)` : un champ en trop est un 400). Listes nettoyees,
 * temps moyen entier (colonne `Int`), texte vide -> null.
 */
export const toKnowledgeBody = (draft: KnowledgeDraft) => ({
  errorCode: draft.errorCode.trim(),
  title: draft.title.trim(),
  brand: draft.brand?.trim() || null,
  machineType: draft.machineType?.trim() || null,
  symptoms: cleanList(draft.symptoms),
  causes: cleanList(draft.causes),
  solutions: cleanList(draft.solutions),
  partsNeeded: cleanList(draft.partsNeeded),
  avgRepairTime:
    draft.avgRepairTime === null || !Number.isFinite(draft.avgRepairTime)
      ? null
      : Math.max(0, Math.round(draft.avgRepairTime)),
});

const minutesBetween = (from: string, to: string | null): number | null => {
  if (!to) return null;
  const minutes = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
};

export const toKnowledgeIntervention = (dto: KnowledgeInterventionDto): KnowledgeIntervention => ({
  id: dto.id,
  createdAt: dto.createdAt,
  durationMinutes: minutesBetween(dto.createdAt, dto.resolvedAt),
  technicianName: dto.assignedTo?.name ?? null,
  machineName: dto.machine?.name ?? null,
  // Le serveur regroupe sur `resolutionAction`, que le schema actuel ne porte
  // plus : `actionTaken` est le champ reellement renseigne.
  action: dto.resolutionAction || dto.actionTaken || 'Autre',
  report: dto.report || null,
  images: dto.reportImages ?? [],
  audio: dto.reportAudio || null,
  hasSnapshot: dto.sensorSnapshot !== null && dto.sensorSnapshot !== undefined,
  verified: dto.verificationStatus === 'PASSED',
});

export const toKnowledgeInterventions = (dto: KnowledgeInterventionsDto): KnowledgeInterventions => ({
  interventions: (dto.interventions ?? []).map(toKnowledgeIntervention),
  actionSummary: (dto.actionSummary ?? []).map((stat) => ({
    action: stat.action,
    count: stat.count,
    avgDuration: stat.avgDuration,
    technicians: stat.technicians ?? [],
  })),
  total: dto.total ?? 0,
});
