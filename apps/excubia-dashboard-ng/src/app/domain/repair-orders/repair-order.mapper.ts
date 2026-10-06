import { eventInstant, eventValue } from '@domain/events/event.mapper';
import { PRIORITY_ORDER } from '@shared/labels';
import type {
  DetectionDto,
  EscalationNotificationDto,
  FaultHistoryItemDto,
  GroupedOrdersPageDto,
  KnowledgeEntryDto,
  RepairOrderDto,
  ResolveRepairOrderBody,
} from './repair-order.dto';
import type {
  EscalationNotice,
  GroupedOrdersPage,
  KnowledgeSuggestion,
  OrderDetection,
  OrderDurations,
  PreviousFix,
  RepairOrder,
  ResolveCommand,
  SensorSnapshot,
  SnapshotSeries,
} from './repair-order.model';

const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asString = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/**
 * `sensorSnapshot` est un JSON libre (colonne `Json?`) ecrit par
 * `sensor-snapshot-builder.ts`. Lecture defensive : une forme inattendue donne
 * un instantane partiel, jamais une exception dans l'ecran de detail.
 *
 * L'instant de chaque point est celui de MESURE (`data.timestamp`) quand il
 * existe : `time` est l'heure d'ingestion, qui ecrase des donnees rejouees en
 * un seul point.
 */
export const toSensorSnapshot = (raw: unknown): SensorSnapshot | null => {
  const snapshot = asRecord(raw);
  if (!Object.keys(snapshot).length) return null;
  const peaks = asRecord(snapshot['peakValues']);
  const reference = asRecord(snapshot['reference']);
  const timeline = Array.isArray(snapshot['timeline']) ? (snapshot['timeline'] as unknown[]) : [];

  const byType = new Map<string, { at: number; value: number }[]>();
  for (const entry of timeline) {
    const record = asRecord(entry);
    const type = asString(record['type']);
    if (!type) continue;
    const value = eventValue(type, record['data']);
    const at = eventInstant(record['data'], String(record['time'] ?? ''));
    if (value === null || Number.isNaN(at)) continue;
    const points = byType.get(type) ?? [];
    points.push({ at, value });
    byType.set(type, points);
  }
  const series: SnapshotSeries[] = [...byType.entries()]
    .filter(([, points]) => points.length > 1)
    .map(([sensorType, points]) => ({ sensorType, points: points.sort((a, b) => a.at - b.at) }));

  return {
    triggerType: asString(snapshot['triggerType']),
    triggerAt: asString(snapshot['triggerTime']),
    peakCurrent: asNumber(peaks['current']),
    peakVibration: asNumber(peaks['vibration']),
    referenceCurrent: asNumber(reference['current']),
    referenceVibration: asNumber(reference['vibration']),
    series,
  };
};

const toDetection = (dto: DetectionDto | null | undefined): OrderDetection | null =>
  dto
    ? {
        metric: dto.metric,
        windowStart: dto.windowStart ?? null,
        windowEnd: dto.windowEnd ?? null,
        label: dto.label ?? null,
        normalBelow: dto.thresholds?.normalBelow ?? null,
        alertAtOrAbove: dto.thresholds?.alertAtOrAbove ?? null,
        unit: dto.thresholds?.unit ?? '',
      }
    : null;

export const toRepairOrder = (dto: RepairOrderDto): RepairOrder => {
  const machine = dto.machine
    ? {
        id: dto.machine.id,
        name: dto.machine.name,
        zone: dto.machine.zone ?? null,
        brand: dto.machine.brand ?? null,
        type: dto.machine.type ?? null,
        line: dto.machine.line ?? null,
        status: dto.machine.status ?? null,
      }
    : null;
  const assignee = dto.assignedTo
    ? { id: dto.assignedTo.id, name: dto.assignedTo.name, role: dto.assignedTo.role ?? null }
    : null;
  return {
    id: dto.id,
    machineId: dto.machineId,
    machine,
    machineName: machine?.name ?? '—',
    zone: machine?.zone ?? null,
    status: dto.status,
    priority: dto.priority,
    priorityRank: PRIORITY_ORDER.indexOf(dto.priority),
    description: dto.description ?? null,
    errorCode: dto.errorCode ?? null,
    assignee,
    assigneeName: assignee?.name ?? '',
    acceptedById: dto.acceptedByUserId ?? null,
    resolvedById: dto.resolvedByUserId ?? null,
    createdAt: dto.createdAt,
    acceptedAt: dto.acceptedAt ?? null,
    resolvedAt: dto.resolvedAt ?? null,
    verifiedAt: dto.verifiedAt ?? null,
    closedAt: dto.closedAt ?? null,
    reopenedAt: dto.reopenedAt ?? null,
    reopenReason: dto.reopenReason ?? null,
    verificationStatus: dto.verificationStatus ?? null,
    inconsistencyDetected: dto.inconsistencyDetected === true,
    report: dto.report ?? null,
    photos: dto.reportImages ?? [],
    audioUrl: dto.reportAudio || null,
    actionTaken: dto.actionTaken ?? null,
    rootCause: dto.rootCause ?? null,
    // Le composant mis en cause vit, pour raisons historiques, dans `feedbackSubcategory`.
    component: dto.feedbackSubcategory ?? null,
    feedbackType: dto.feedbackType ?? null,
    sensorSnapshot: toSensorSnapshot(dto.sensorSnapshot),
    detection: toDetection(dto.detection),
  };
};

export const toGroupedOrdersPage = (dto: GroupedOrdersPageDto): GroupedOrdersPage => ({
  groups: dto.groups.map((group) => ({
    machineId: group.machine.id,
    machineName: group.machine.name,
    zone: group.machine.zone,
    count: group.count,
    highestPriority: group.highestPriority,
    latestCreatedAt: group.latestCreatedAt,
    latestPreview: group.latestPreview,
    latestErrorCode: group.latestErrorCode,
  })),
  page: dto.page,
  pageSize: dto.pageSize,
  totalGroups: dto.totalGroups,
  totalOrders: dto.totalOrders,
});

export const toEscalationNotice = (dto: EscalationNotificationDto): EscalationNotice => ({
  id: dto.id,
  levelNumber: dto.level?.level ?? null,
  levelName: dto.level?.name ?? 'Niveau inconnu',
  kind: dto.kind === 'REMINDER' || dto.kind === 'RELAUNCH' ? dto.kind : 'ALERT',
  attempt: dto.attempt ?? 1,
  channel: dto.channel,
  recipientName: dto.user?.name ?? null,
  sentAt: dto.sentAt,
  respondedAt: dto.responded ? (dto.respondedAt ?? null) : null,
});

export const toKnowledgeSuggestion = (dto: KnowledgeEntryDto): KnowledgeSuggestion => ({
  id: dto.id,
  errorCode: dto.errorCode,
  machineType: dto.machineType ?? null,
  brand: dto.brand ?? null,
  title: dto.title,
  symptoms: dto.symptoms ?? [],
  causes: dto.causes ?? [],
  solutions: dto.solutions ?? [],
  partsNeeded: dto.partsNeeded ?? [],
  avgRepairMinutes: dto.avgRepairTime ?? null,
  occurrences: dto.occurrences ?? 0,
  validatedBy: dto.validatedBy ?? null,
});

/**
 * La fiche la plus specifique pour une machine : meme type ET meme marque,
 * puis meme type, puis meme marque, puis une fiche generique (sans type ni
 * marque). Une fiche d'un AUTRE type n'est jamais proposee : ses solutions
 * vaudraient pour une autre machine.
 */
export const pickKnowledgeSuggestion = (
  entries: readonly KnowledgeSuggestion[],
  machineType: string | null,
  brand: string | null,
): KnowledgeSuggestion | null => {
  const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const compatible = entries.filter(
    (entry) => (!entry.machineType || same(entry.machineType, machineType)) && (!entry.brand || same(entry.brand, brand)),
  );
  const score = (entry: KnowledgeSuggestion) =>
    (same(entry.machineType, machineType) ? 2 : 0) + (same(entry.brand, brand) ? 1 : 0);
  // Tri stable : a score egal, l'ordre serveur (occurrences decroissantes) fait foi.
  return [...compatible].sort((a, b) => score(b) - score(a))[0] ?? null;
};

export const toPreviousFix = (dto: FaultHistoryItemDto): PreviousFix => ({
  id: dto.id,
  errorCode: dto.errorCode,
  status: dto.status,
  openedAt: dto.openedAt,
  resolvedAt: dto.resolvedAt,
  minutesToResolve: dto.minutesToResolve,
  resolvedBy: dto.resolvedBy,
  report: dto.report,
  actionTaken: dto.actionTaken,
  photos: dto.photos ?? [],
  audioUrl: dto.audio || null,
});

/** Interventions anterieures sur le MEME code d'erreur, hors l'ordre courant. */
export const previousFixesFor = (
  history: readonly PreviousFix[],
  orderId: string,
  errorCode: string | null,
): readonly PreviousFix[] =>
  errorCode ? history.filter((fix) => fix.id !== orderId && fix.errorCode === errorCode) : [];

/**
 * Corps EXACT de la cloture : Joi refuse toute cle inconnue ou interdite dans
 * la branche (`actionTaken` sur une fausse alerte = 400). Les champs vides
 * sont omis plutot qu'envoyes vides.
 */
export const toResolveBody = (
  command: ResolveCommand,
  photos: readonly string[],
  audioUrl: string | null,
): ResolveRepairOrderBody => {
  const body: ResolveRepairOrderBody =
    command.decision === 'TRUE_FAULT'
      ? {
          decision: 'TRUE_FAULT',
          actionTaken: command.actionTaken,
          faultType: command.faultType,
          ...(command.component ? { component: command.component } : {}),
          ...(command.rootCause ? { rootCause: command.rootCause } : {}),
        }
      : { decision: 'FALSE_ALARM', falseAlarmReason: command.falseAlarmReason };
  const comment = command.comment.trim();
  if (comment) body.comment = comment;
  if (photos.length) body.photos = [...photos];
  if (audioUrl) body.audioUrl = audioUrl;
  return body;
};

const secondsBetween = (from: string | null, to: string | null): number | null => {
  if (!from || !to) return null;
  const delta = (Date.parse(to) - Date.parse(from)) / 1000;
  return Number.isFinite(delta) && delta >= 0 ? delta : null;
};

/**
 * Attente / reparation / total. La prise en charge est `acceptedAt` — la seule
 * date qui la marque reellement ; sans elle, attente et reparation restent
 * inconnues plutot que d'etre inventees a partir de la creation.
 */
export const orderDurations = (order: Pick<RepairOrder, 'createdAt' | 'acceptedAt' | 'resolvedAt'>): OrderDurations => ({
  waitSeconds: secondsBetween(order.createdAt, order.acceptedAt),
  repairSeconds: secondsBetween(order.acceptedAt, order.resolvedAt),
  totalSeconds: secondsBetween(order.createdAt, order.resolvedAt),
});
