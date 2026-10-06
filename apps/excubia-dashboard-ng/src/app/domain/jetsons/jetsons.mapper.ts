import type {
  DetectedJetsonDto,
  JetsonAssignmentDto,
  JetsonCommandResultDto,
  JetsonDto,
  JetsonPresenceDto,
  JetsonSensorsDto,
} from './jetsons.dto';
import type {
  AdoptJetsonCommand,
  DeclareJetsonCommand,
  DetectedJetson,
  Jetson,
  JetsonAssignment,
  JetsonCommandResult,
  JetsonPresence,
  JetsonSensorReport,
  JetsonSensorRow,
} from './jetsons.model';

const trimmedOrNull = (value: string | null | undefined): string | null => value?.trim() || null;

/**
 * Le serveur declare "en ligne" sur le PLUS RECENT des deux signes de vie ;
 * afficher l'un sans l'autre pourrait dater un boitier en ligne d'il y a une heure.
 */
export const latestSignal = (...isoDates: readonly (string | null | undefined)[]): string | null => {
  let best: string | null = null;
  let bestTime = -Infinity;
  for (const iso of isoDates) {
    if (!iso) continue;
    const time = Date.parse(iso);
    if (!Number.isNaN(time) && time > bestTime) {
      best = iso;
      bestTime = time;
    }
  }
  return best;
};

export const toJetson = (dto: JetsonDto): Jetson => ({
  id: dto.id,
  matricule: dto.matricule,
  label: dto.label,
  displayName: dto.label?.trim() || dto.matricule.slice(0, 8),
  status: dto.status,
  online: dto.online,
  lastSignalAt: latestSignal(dto.lastHeartbeatAt, dto.lastSeenAt),
  lastKnownIp: dto.lastKnownIp,
  source: dto.source,
  companyId: dto.companyId,
  companyName: dto.company?.name ?? null,
  machine: dto.machine ? { id: dto.machine.id, name: dto.machine.name, zone: dto.machine.zone ?? null } : null,
  health: dto.heartbeat
    ? { uptimeSeconds: dto.heartbeat.uptimeSeconds, cpuTempC: dto.heartbeat.cpuTempC }
    : null,
});

export const toJetsonPresence = (dto: JetsonPresenceDto): JetsonPresence => ({
  id: dto.id,
  online: dto.online,
  lastSignalAt: dto.lastSignalAt,
});

export const toDetectedJetson = (dto: DetectedJetsonDto): DetectedJetson => ({
  matricule: dto.matricule,
  label: dto.label,
  ip: dto.ip,
  source: dto.source,
  sensors: dto.sensors ?? [],
  lastSeenAt: dto.lastSeenAt,
  online: dto.online,
});

/**
 * Croise capteurs DECLARES et OBSERVES : l'ecart entre les deux listes est le
 * diagnostic. Comparaison insensible a la casse (l'appareil annonce `current`,
 * la telemetrie publie `CURRENT`). Les silencieux viennent en dernier.
 */
export const toSensorReport = (dto: JetsonSensorsDto): JetsonSensorReport => {
  const declared = dto.declared ?? [];
  const declaredKeys = new Set(declared.map((type) => type.toUpperCase()));
  const observedKeys = new Set(dto.observed.map((row) => row.type.toUpperCase()));

  const observed: JetsonSensorRow[] = dto.observed.map((row) => ({
    type: row.type,
    count: row.count,
    lastAt: row.lastAt,
    // Sans declaration du tout, on ne peut rien reprocher a un capteur observe.
    diagnostic: declared.length > 0 && !declaredKeys.has(row.type.toUpperCase()) ? 'undeclared' : 'ok',
  }));
  const silent: JetsonSensorRow[] = declared
    .filter((type) => !observedKeys.has(type.toUpperCase()))
    .map((type) => ({ type, count: 0, lastAt: null, diagnostic: 'silent' }));

  return { declared, since: dto.since, rows: [...observed, ...silent] };
};

export const toJetsonAssignment = (dto: JetsonAssignmentDto): JetsonAssignment => ({
  id: dto.id,
  machineName: dto.machine?.name ?? '—',
  zone: dto.machine?.zone ?? null,
  companyName: dto.company?.name ?? null,
  boundAt: dto.boundAt,
  unboundAt: dto.unboundAt,
  current: dto.unboundAt === null,
});

export const toCommandResult = (dto: JetsonCommandResultDto): JetsonCommandResult => ({
  command: dto.command,
  delivered: dto.delivered === true,
  detail: dto.detail ?? null,
});

/** Corps de `POST /jetsons` : champs vides omis (le serveur genere alors le matricule). */
export const toDeclareBody = (command: DeclareJetsonCommand): Record<string, string> => {
  const body: Record<string, string> = {};
  const label = trimmedOrNull(command.label);
  const matricule = trimmedOrNull(command.matricule);
  if (label) body['label'] = label;
  if (matricule) body['matricule'] = matricule;
  if (command.companyId) body['companyId'] = command.companyId;
  return body;
};

/** Corps de `POST /jetsons/adopt` : sans `companyId`, le boitier va au pool plateforme. */
export const toAdoptBody = (command: AdoptJetsonCommand): Record<string, string> => {
  const body: Record<string, string> = { matricule: command.matricule };
  const label = trimmedOrNull(command.label);
  if (label) body['label'] = label;
  if (command.companyId) body['companyId'] = command.companyId;
  return body;
};
