import type {
  CoverageDto,
  EscalationLevelDto,
  EscalationStatusDto,
  EscalationRuleDto,
  RecipientDto,
  RuleBodyDto,
} from './escalation.dto';
import type {
  CoverageReport,
  CreateRuleCommand,
  EscalationLevel,
  EscalationPhase,
  EscalationRule,
  EscalationStatus,
  EscalationStep,
  Recipient,
  SaveRuleCommand,
} from './escalation.model';

const byRankThenCreation = (a: EscalationLevelDto, b: EscalationLevelDto): number =>
  a.level - b.level || (a.createdAt ?? '').localeCompare(b.createdAt ?? '');

/**
 * Regle d'escalade.
 *
 * Les destinataires n'existent cote serveur que comme lignes de jointure
 * (`users[].userId`) : on les aplatit en `userIds`. Les rangs en double —
 * heritage de l'ancien ecran — sont signales plutot que corriges : les
 * renumeroter en silence changerait l'ordre d'escalade reel.
 */
export const toEscalationRule = (dto: EscalationRuleDto): EscalationRule => {
  const sorted = [...(dto.levels ?? [])].sort(byRankThenCreation);
  const rankCounts = new Map<number, number>();
  for (const level of sorted) rankCounts.set(level.level, (rankCounts.get(level.level) ?? 0) + 1);

  return {
    id: dto.id,
    companyId: dto.companyId,
    name: dto.name,
    machineId: dto.machineId || null,
    zone: dto.zone || null,
    machineType: dto.machineType || null,
    brand: dto.brand || null,
    priority: dto.priority || null,
    isDefault: dto.isDefault,
    isActive: dto.isActive,
    levels: sorted.map(
      (level): EscalationLevel => ({
        id: level.id,
        ruleId: level.ruleId,
        name: level.name,
        level: level.level,
        delayMinutes: level.delayMinutes,
        maxAttempts: Math.max(1, level.maxAttempts ?? 1),
        remindPrevious: level.remindPrevious ?? true,
        channels: (level.channels ?? []).map((channel) => channel.toLowerCase()),
        userIds: (level.users ?? []).map((user) => user.userId),
        duplicateRank: (rankCounts.get(level.level) ?? 0) > 1,
      }),
    ),
  };
};

export const toCoverageReport = (dto: CoverageDto): CoverageReport => ({
  machines: dto.machines,
  total: dto.total,
  missing: dto.missing,
  missingAndActive: dto.missingAndActive,
  missingSilent: Math.max(0, dto.missing - dto.missingAndActive),
  fallbackOnly: dto.fallbackOnly,
});

export const toRecipient = (dto: RecipientDto): Recipient => ({
  id: dto.id,
  name: dto.name,
  zoneLabels: (dto.zone ?? '')
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean),
});

/**
 * Corps de regle — EXACTEMENT les cles du schema Joi (`unknown(false)`).
 *
 * Le rang de chaque niveau est sa position : un « niveau 3 » sans niveau 2
 * escaladerait dans un ordre que personne n'a voulu. `companyId` n'est ajoute
 * qu'a la creation : le schema de modification le refuse.
 */
export const toRuleBody = (command: SaveRuleCommand | CreateRuleCommand): RuleBodyDto => {
  const trimmed = (value: string | null): string | null => value?.trim() || null;
  const body: RuleBodyDto = {
    name: command.name.trim(),
    machineId: command.machineId || null,
    zone: trimmed(command.zone),
    brand: trimmed(command.brand),
    machineType: trimmed(command.machineType),
    // `null` et non une cle absente : le serveur ne modifie pas un champ omis,
    // et une priorite effacee dans le formulaire restait donc en place.
    priority: command.priority || null,
    isDefault: command.isDefault,
    isActive: command.isActive,
    levels: command.levels.map((level, index) => ({
      ...(level.id ? { id: level.id } : {}),
      name: level.name.trim() || `Niveau ${index + 1}`,
      level: index + 1,
      delayMinutes: level.delayMinutes,
      maxAttempts: level.maxAttempts,
      remindPrevious: level.remindPrevious,
      channels: [...level.channels],
      userIds: [...level.userIds],
    })),
  };
  return 'companyId' in command && command.companyId ? { ...body, companyId: command.companyId } : body;
};

const phaseOf = (dto: EscalationStatusDto): EscalationPhase => {
  if (dto.acceptedAt || !['OPEN', 'REOPENED'].includes(dto.status)) return dto.acceptedAt ? 'accepted' : 'idle';
  if (dto.acknowledgedAt) return 'acknowledged';
  if (dto.exhaustedAt) return 'exhausted';
  if (dto.pausedAt) return 'paused';
  return dto.currentLevel ? 'running' : 'idle';
};

/** Etat de l'echelle d'un ordre : les envois et les gestes fondus en une seule liste. */
export const toEscalationStatus = (dto: EscalationStatusDto): EscalationStatus => ({
  orderId: dto.repairOrderId,
  phase: phaseOf(dto),
  minutesWithoutResponse: dto.minutesWithoutResponse,
  currentLevel: dto.currentLevel,
  currentLevelName: dto.currentLevelName,
  attempt: dto.attempt,
  maxAttempts: dto.maxAttempts,
  nextAt: dto.nextAt,
  acknowledgedBy: dto.acknowledgedBy?.name ?? null,
  acknowledgedAt: dto.acknowledgedAt,
  acceptedBy: dto.acceptedBy?.name ?? null,
  levels: dto.levels.map((level) => ({
    index: level.index,
    name: level.name,
    delayMinutes: level.delayMinutes,
    maxAttempts: level.maxAttempts,
    recipients: level.users.map((user) => ({ id: user.id, name: user.name, declined: user.declined })),
  })),
  steps: dto.timeline.map(
    (entry): EscalationStep =>
      'users' in entry
        ? {
            at: entry.at,
            type: entry.type,
            level: entry.level,
            levelName: entry.levelName,
            attempt: entry.attempt,
            people: entry.users.map((user) => ({ name: user.name, responded: user.responded })),
          }
        : {
            at: entry.at,
            type: entry.type,
            level: entry.level,
            levelName: null,
            attempt: null,
            people: entry.by ? [{ name: entry.by.name, responded: false }] : [],
          },
  ),
});
