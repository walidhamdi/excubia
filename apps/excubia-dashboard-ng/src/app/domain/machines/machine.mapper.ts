import type {
  AssignedTechnician,
  Machine,
  MachineJetsonRef,
  MachineSleep,
  MachineState,
} from './machine.model';
import type { AssignedTechnicianDto, JetsonOnMachineDto, MachineDto } from './machine.dto';

/** Le plus recent de deux instants ISO, null si aucun. */
const latestOf = (a: string | null | undefined, b: string | null | undefined): string | null => {
  if (!a) return b ?? null;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
};

const toJetsonRef = (dto: JetsonOnMachineDto): MachineJetsonRef => ({
  id: dto.id,
  matricule: dto.matricule,
  label: dto.label || dto.matricule,
  lastKnownIp: dto.lastKnownIp,
  // Absent = le serveur n'a pas su statuer : on n'affiche pas "en ligne".
  online: dto.online ?? false,
  lastSeenAt: latestOf(dto.lastHeartbeatAt, dto.lastSeenAt),
});

const toState = (dto: MachineDto): MachineState | null =>
  dto.stateSpans?.[0]
    ? {
        category: dto.stateSpans[0].category,
        since: dto.stateSpans[0].startedAt,
        reasonCode: dto.stateSpans[0].reasonCode,
      }
    : null;

const toSleep = (dto: MachineDto): MachineSleep | null =>
  dto.sleepMode
    ? {
        reason: dto.sleepReason ?? null,
        startedAt: dto.sleepStartedAt ?? null,
        expectedEndAt: dto.sleepExpectedEndAt ?? null,
        wakePending: dto.wakeMode === 'PENDING',
        wakePendingSince: dto.wakePendingSince ?? null,
        startedFrom: dto.sleepStartedFrom ?? null,
        autoWake: dto.sleepAutoWake ?? false,
      }
    : null;

/**
 * DTO -> domaine.
 *
 * `technicians` arrive sous forme de lignes de table de jointure
 * (`{ technician: {...} }`) : detail de persistance Prisma qui n'a rien a
 * faire dans une vue. On l'aplatit ici, une fois pour toutes.
 */
export const toMachine = (dto: MachineDto): Machine => ({
  id: dto.id,
  name: dto.name,
  type: dto.type,
  brand: dto.brand,
  line: dto.line,
  status: dto.status,
  matricule: dto.matricule,
  companyId: dto.companyId,
  zone: dto.assignedZone ? { id: dto.assignedZone.id, name: dto.assignedZone.name } : null,
  technicians: (dto.technicians ?? []).map((row) => row.technician),
  jetson: dto.jetson ? toJetsonRef(dto.jetson) : null,
  state: toState(dto),
  sleep: toSleep(dto),
  learningMode: dto.learningMode ?? 'SHADOW',
  lastEventAt: dto.lastEventAt ?? null,
});

/**
 * Applique a une machine connue la reponse PARTIELLE d'une ecriture.
 *
 * Les endpoints d'action (reset, reveil, zone) ne renvoient pas tous les memes
 * relations : `wake` ne renvoie aucune relation, `reset` renvoie le boitier
 * sans sa presence. Remplacer l'objet effacerait a l'ecran la zone, les
 * techniciens ou l'etat « en ligne ». Seules les relations PRESENTES dans la
 * reponse sont reprises ; les colonnes scalaires, elles, sont toujours la.
 */
export const patchMachine = (current: Machine, dto: MachineDto): Machine => {
  const fresh = toMachine(dto);
  const jetson =
    'jetson' in dto
      ? fresh.jetson && current.jetson?.id === fresh.jetson.id && dto.jetson?.online === undefined
        ? { ...fresh.jetson, online: current.jetson.online }
        : fresh.jetson
      : current.jetson;
  return {
    ...fresh,
    zone: 'assignedZone' in dto ? fresh.zone : current.zone,
    technicians: 'technicians' in dto ? fresh.technicians : current.technicians,
    jetson,
    state: 'stateSpans' in dto ? fresh.state : current.state,
  };
};

export const toAssignedTechnician = (dto: AssignedTechnicianDto): AssignedTechnician => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
});
