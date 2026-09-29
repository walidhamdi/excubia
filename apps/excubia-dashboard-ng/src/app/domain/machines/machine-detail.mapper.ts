import { toSensorEvent } from '@domain/events/event.mapper';
import type {
  AvailableJetsonDto,
  FaultRecordDto,
  HeartbeatDto,
  JetsonCamerasDto,
  LearningStatusDto,
  MachineRepairOrderDto,
  PlannedStopDto,
  TimelinePageDto,
} from './machine-detail.dto';
import type {
  AvailableJetson,
  FaultRecord,
  JetsonCamera,
  JetsonHealth,
  LearningStatus,
  MachineRepairOrder,
  PlannedStop,
  TimelinePage,
} from './machine-detail.model';

export const toJetsonHealth = (dto: HeartbeatDto): JetsonHealth => {
  if (dto.reason !== undefined)
    return dto.reason === 'no_jetson_bound' ? { kind: 'no-jetson' } : { kind: 'no-heartbeat' };
  return {
    kind: 'reported',
    online: dto.online,
    lastSeenAt: dto.lastSeenAt,
    uptimeSec: dto.uptimeSeconds ?? 0,
    cpuTempC: dto.cpuTempC ?? null,
    cpuPercent: dto.cpuPercent ?? null,
    memoryPercent: dto.memoryPercent ?? null,
    cameras: dto.camerasConfigured ?? 0,
    ocrActive: dto.ocrActive ?? false,
  };
};

export const toTimelinePage = (dto: TimelinePageDto): TimelinePage => ({
  items: dto.items.map(toSensorEvent),
  total: dto.total,
  skip: dto.skip,
  take: dto.take,
});

export const toFaultRecord = (dto: FaultRecordDto): FaultRecord => {
  const partsUsed = dto.partsUsed ?? [];
  const photos = dto.photos ?? [];
  return {
    id: dto.id,
    errorCode: dto.errorCode,
    description: dto.description,
    priority: dto.priority,
    status: dto.status,
    metric: dto.metric,
    openedAt: dto.openedAt,
    minutesToResolve: dto.minutesToResolve,
    resolvedBy: dto.resolvedBy,
    report: dto.report,
    actionTaken: dto.actionTaken,
    partsUsed,
    photos,
    audio: dto.audio,
    hasDetails: Boolean(
      dto.report || dto.actionTaken || partsUsed.length || photos.length || dto.audio,
    ),
  };
};

export const toPlannedStop = (dto: PlannedStopDto): PlannedStop => ({
  id: dto.id,
  type: dto.type,
  description: dto.description,
  startAt: dto.startAt,
  endAt: dto.endAt,
});

export const toAvailableJetson = (dto: AvailableJetsonDto): AvailableJetson => ({
  id: dto.id,
  label: dto.label || dto.matricule.slice(0, 8),
  matricule: dto.matricule,
  online: dto.online ?? false,
});

export const toMachineRepairOrder = (dto: MachineRepairOrderDto): MachineRepairOrder => ({
  id: dto.id,
  status: dto.status,
  priority: dto.priority,
  description: dto.description,
  errorCode: dto.errorCode,
  createdAt: dto.createdAt,
});

export const toLearningStatus = (dto: LearningStatusDto): LearningStatus => ({
  mode: dto.mode,
  progress: dto.progress,
  daysRemaining: dto.daysRemaining,
  durationDays: dto.durationDays,
  eventsObserved: dto.eventsObserved ?? 0,
  cyclesObserved: dto.cyclesObserved ?? 0,
  startedAt: dto.startedAt,
  ready: dto.ready,
});

/** Flux MJPEG servis par le boitier lui-meme, un port par camera. */
export const toJetsonCameras = (dto: JetsonCamerasDto, jetsonIp: string): JetsonCamera[] =>
  (dto.cameras ?? []).map((camera) => {
    const status = camera.status ?? 'offline';
    return {
      id: camera.id,
      label: camera.label ?? camera.id,
      role: camera.role ?? 'unknown',
      status,
      streamUrl:
        status !== 'offline' && camera.port
          ? `http://${jetsonIp}:${camera.port}/video?device=${encodeURIComponent(String(camera.device ?? 0))}`
          : null,
    };
  });
