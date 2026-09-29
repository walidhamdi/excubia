import type { CreatePlannedStopBodyDto, PlannedStopDto } from './planned-stop.dto';
import type { CreatePlannedStopCommand, PlannedStop } from './planned-stop.model';

export const toPlannedStop = (dto: PlannedStopDto): PlannedStop => ({
  id: dto.id,
  machineId: dto.machineId,
  machineName: dto.machine?.name ?? '—',
  companyId: dto.machine?.companyId ?? null,
  type: dto.type,
  description: dto.description?.trim() || null,
  startAt: dto.startAt,
  endAt: dto.endAt,
});

/** Dates en ISO UTC : le serveur les relit avec `new Date()`, sans fuseau implicite. */
export const toCreatePlannedStopBody = (command: CreatePlannedStopCommand): CreatePlannedStopBodyDto => ({
  machineId: command.machineId,
  type: command.type,
  ...(command.description.trim() ? { description: command.description.trim() } : {}),
  startAt: command.startAt.toISOString(),
  endAt: command.endAt.toISOString(),
});
