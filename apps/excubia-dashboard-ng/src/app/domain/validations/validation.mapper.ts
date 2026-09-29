import type { AnswerBodyDto, ValidationRequestDto } from './validation.dto';
import {
  FAULT_TYPES,
  STOP_ANSWERS,
  VALIDATION_LABELS,
  type AnswerCommand,
  type ValidationRequest,
} from './validation.model';

const labelOf = (list: readonly { value: string; label: string }[], value: string): string =>
  list.find((item) => item.value === value)?.label ?? value;

/** Anciennes reponses du mobile a FAULT_REAL, avant l'etiquette `label`. */
const LEGACY_FAULT_ANSWERS: Readonly<Record<string, string>> = {
  REAL: 'Panne réelle',
  FALSE_ALARM: 'Fausse alarme',
};

/**
 * `label` fait foi quand il est present ; sinon `answer` (STOP_REASON, ou
 * reponse historique du mobile). Jamais d'exception sur une valeur inconnue :
 * elle s'affiche brute.
 */
export const answerText = (dto: Pick<ValidationRequestDto, 'label' | 'faultType' | 'answer' | 'status'>): string | null => {
  if (dto.label) {
    const label = labelOf(VALIDATION_LABELS, dto.label);
    return dto.faultType ? `${label} — ${labelOf(FAULT_TYPES, dto.faultType)}` : label;
  }
  if (dto.answer) return LEGACY_FAULT_ANSWERS[dto.answer] ?? labelOf(STOP_ANSWERS, dto.answer);
  return null;
};

export const toValidationRequest = (dto: ValidationRequestDto): ValidationRequest => ({
  id: dto.id,
  kind: dto.kind,
  status: dto.status,
  metric: dto.metric,
  windowStart: dto.windowStart,
  windowEnd: dto.windowEnd ?? null,
  createdAt: dto.createdAt,
  machineId: dto.machine?.id ?? null,
  machineName: dto.machine?.name ?? '—',
  answerText: answerText(dto),
  comment: dto.comment?.trim() || null,
  answeredAt: dto.answeredAt ?? null,
  answeredByName: dto.answeredBy?.name ?? null,
  targetUserIds: dto.targets ? dto.targets.map((target) => target.userId) : null,
});

/** Corps de reponse — uniquement les cles de `answerSchema`, jamais de champ vide. */
export const toAnswerBody = (command: AnswerCommand): AnswerBodyDto => {
  const comment = command.comment.trim();
  const base: AnswerBodyDto =
    command.kind === 'FAULT_REAL'
      ? { label: command.label, ...(command.label === 'REAL_FAULT' && command.faultType ? { faultType: command.faultType } : {}) }
      : { answer: command.answer };
  return comment ? { ...base, comment } : base;
};
