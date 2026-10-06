/** Les 5 rôles du serveur. `ADMIN` a été renommé `CLIENT_ADMIN` (lot RBAC). */
export type Role = 'SUPER_ADMIN' | 'CLIENT_ADMIN' | 'SUPERVISOR' | 'CONTROLLER' | 'TECHNICIAN'

/** Société cliente (usine) — le tenant racine. */
export type Company = {
  id: string; name: string; slug: string; enrollmentToken: string; isActive: boolean; createdAt: string
  _count?: { users: number; zones: number; machines: number }
}

/** Zone d'usine, rattachée à une société. */
export type Zone = {
  id: string; name: string; companyId: string; createdAt: string
  _count?: { machines: number }
  company?: { id: string; name: string; slug: string }
  machines?: { id: string; name: string; status: string }[]
}

export type Machine = {
  id: string; name: string; brand: string; type: string; zone: string; line: string; status: string; config: any; createdAt: string;
  // `matricule` est l'identité BUSINESS de l'équipement. Elle n'est plus
  // flashée sur quoi que ce soit : depuis le lot flotte, ce qu'on flashe
  // appartient au boîtier (`Jetson.matricule`).
  matricule?: string;
  // Boîtier edge actuellement affecté à cette machine, ou null. C'est lui qui
  // porte l'IP — elle décrit le device, pas l'équipement.
  jetson?: JetsonRef | null;
  companyId?: string;
  zoneId?: string | null;
  assignedZone?: { id: string; name: string } | null;
  technicians?: { technician: { id: string; name: string; email: string } }[];
  /** Période d'état ouverte (0 ou 1). Amorce l'affichage avant le premier événement socket. */
  stateSpans?: MachineStateSpan[];
  learningMode?: 'SHADOW' | 'VALIDATION' | 'ACTIVE';
  learningStartedAt?: string;
  learningDurationDays?: number;
  shadowEventsCount?: number;
  shadowCyclesObserved?: number;
  sleepMode?: boolean;
  sleepReason?: string | null;
  sleepStartedAt?: string | null;
  sleepDurationMinutes?: number;
  sleepExpectedEndAt?: string | null;
  sleepAutoWake?: boolean;
  sleepWokeAt?: string | null;
  sleepStartedBy?: string | null;
  sleepStartedFrom?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE' | null;
  wakeMode?: 'NONE' | 'PENDING' | 'DONE';
  wakePendingSince?: string | null;
  wakeMethod?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE' | 'AUTO_TIMEOUT' | 'AUTO_ACTIVITY' | 'ADMIN_EXTEND' | null;
  wakeBy?: string | null;
}

/**
 * Santé rapportée par le boîtier lui-même, à chaque heartbeat.
 *
 * `lastSeenAt` date le dernier message reçu : c'est lui qui décide en ligne /
 * hors ligne, pas `status`, qui n'est que ce que le boîtier a déclaré la
 * dernière fois qu'il parlait — donc toujours « online », y compris pour un
 * appareil muet depuis trois jours.
 */
export type JetsonHeartbeat = {
  status: string
  lastSeenAt: string
  uptimeSeconds: number
  cpuTempC: number | null
  cpuPercent: number | null
  memoryPercent: number | null
  camerasConfigured: number
  ocrActive: boolean
}

/** Boîtier vu depuis la machine qu'il surveille. */
export type JetsonRef = {
  id: string; matricule: string; label: string | null; lastKnownIp: string | null
  /** Présence calculée PAR LE SERVEUR — ne pas la recalculer ici. */
  online?: boolean
  lastHeartbeatAt?: string | null
  lastSeenAt?: string | null
  heartbeat?: JetsonHeartbeat | null
}

/**
 * Boîtier edge physique — l'unité déplaçable de la flotte.
 *
 * Deux rattachements distincts : l'ALLOCATION (`company`, qui décide de
 * l'usine propriétaire, réservée au super-admin) et le BINDING (`machine`,
 * qui décide de ce qu'il surveille, à la main de l'admin d'usine).
 *
 * `status` et `online` sont calculés par le serveur, jamais stockés.
 */
export type Jetson = {
  id: string
  matricule: string
  label: string | null
  status: 'UNALLOCATED' | 'AVAILABLE' | 'BOUND'
  online: boolean
  companyId: string | null
  company: { id: string; name: string; slug: string } | null
  machineId: string | null
  machine: { id: string; name: string; zone: string; companyId: string } | null
  lastKnownIp: string | null
  lastHeartbeatAt: string | null
  lastSeenAt: string | null
  source: string
  heartbeat: { status: string; lastSeenAt: string; uptimeSeconds: number; cpuTempC: number | null } | null
}

export type User = {
  /** Rôle porteur des permissions. `role` (l'enum) n'est plus qu'une étiquette. */
  roleId?: string | null
  roleName?: string | null
  id: string; name: string; email: string; phone: string; role: string; zone: string; skills: string[]; isActive: boolean
  /** null pour un SUPER_ADMIN, qui n'appartient à aucune société. */
  companyId?: string | null
}

/** Ce que renvoie `/auth/me` et `/auth/login`. */
export type CurrentUser = {
  id: string; name: string; email: string; role: Role; zone: string
  companyId: string | null
  company?: { id: string; name: string; slug: string } | null
  /**
   * Permissions effectives, telles que le serveur les a relues en base.
   * L'interface s'en sert pour ne pas proposer une action qui échouerait —
   * c'est de l'UX, le serveur fait foi.
   */
  permissions?: string[]
  roleId?: string | null
  roleName?: string | null
}

export type Ticket = {
  id: string; status: string; priority: string; description: string; errorCode: string; createdAt: string;
  machine: Machine; userId: string | null; assignedTo: User | null;
  verificationStatus: string | null; inconsistencyDetected: boolean;
  report: string | null; actionTaken: string | null;
  assignedAt: string | null; resolvedAt: string | null; closedAt: string | null;
  reopenedAt: string | null; reopenReason: string | null;
}

export type Event = {
  id: string; sensorType: string; state: string; data: any; createdAt: string; machine: Machine
}

export type EscalationLevel = {
  id: string; name: string; level: number; delayMinutes: number; channels: string[]; users: any[]
}

export type EscalationRule = {
  id: string; name: string; zone: string; machineType: string; brand: string; priority: string; isDefault: boolean; isActive: boolean; levels: EscalationLevel[]
}

export type PlannedStop = {
  id: string; machineId: string; type: string; description: string; startAt: string; endAt: string; isRecurring: boolean; machine: Machine
}

export type KnowledgeEntry = {
  id: string; errorCode: string; machineType: string; brand: string; title: string; symptoms: string[];
  causes: string[]; solutions: string[]; avgRepairTime: number; occurrences: number; partsNeeded: string[];
  validatedBy?: string; lastValidatedAt?: string; createdAt?: string;
}

/* ═══ TEMPS D'ARRÊT ═══
 *
 * Miroir des DTO de `downtime.service.ts`. Les périodes d'état sont la source
 * de vérité du temps d'arrêt côté serveur ; le « Downtime total » que cette
 * interface affichait auparavant était calculé à partir des tickets résolus,
 * c'est-à-dire la latence de traitement des ordres et non l'arrêt des machines.
 */

/** `MachineStateCategory` côté Prisma — le nom diffère volontairement. */
export type MachineStateCategory =
  | 'RUNNING' | 'IDLE' | 'ERROR' | 'PLANNED_STOP' | 'SLEEP' | 'TELEMETRY_LOSS'

export type StopReasonSource =
  | 'PLANNED_STOP' | 'SLEEP' | 'TECHNICIAN' | 'INHERITED' | 'UNRESOLVED'

/**
 * La LIGNE renvoyée par `/downtime/spans` — distincte de `MachineStateSpan`,
 * qui est la charge utile allégée de l'événement socket `machine:state`. Les
 * deux décrivent la même période à deux endroits : l'une pour l'historique
 * mesuré, l'autre pour le badge temps réel.
 */
export type DowntimeSpan = {
  id: string
  machineId: string
  companyId: string
  category: MachineStateCategory
  rawStatus: string
  startedAt: string
  /** `null` = période EN COURS, pas une période sans fin. */
  endedAt: string | null
  durationSec: number | null
  reasonSource: StopReasonSource | null
  reasonCode: string | null
  reasonText: string | null
  reasonAt: string | null
  plannedStopId: string | null
  validationRequestId: string | null
  openedBy: string
  /** `true` = la durée est une BORNE, pas une mesure. */
  closedByRecovery: boolean
  createdAt: string
  machine?: { name: string }
}

export type DowntimeSummary = {
  periodSec: number
  /** Somme de toutes les catégories, `TELEMETRY_LOSS` INCLUS. */
  observedSec: number
  /** Le temps qu'aucune période ne décrit. Ni marche, ni arrêt. */
  unobservedSec: number
  /** Non complétée : une catégorie absente de la fenêtre n'y figure pas. */
  byCategory: { category: MachineStateCategory; sec: number; spans: number }[]
  byReason: {
    reasonSource: StopReasonSource | null
    reasonCode: string | null
    sec: number
    spans: number
  }[]
  /** `RUNNING / (observé − télémétrie perdue)`. `null` si rien n'a été mesuré. */
  availabilityObserved: number | null
  /** `RUNNING / période`. Toute heure non observée compte contre. */
  availabilityWallClock: number | null
}

export type DowntimeCurrent = {
  machineId: string
  /** `null` = aucune période ouverte. C'est un ÉTAT, pas une erreur. */
  span: DowntimeSpan | null
  sinceSec: number | null
}

/**
 * Santé du modèle ML — `GET /ml/accuracy`.
 *
 * Il n'y a délibérément PAS de champ `accuracy` : le chiffre existe hors ligne
 * (93,8 %) et il est trompeur, parce qu'il est presque entièrement fait de
 * vrais négatifs sur un flux où les fenêtres en défaut sont rarissimes — le
 * même modèle a un rappel de 4,3 %. Le serveur rend donc ce qu'il peut établir
 * et NOMME ce qu'il ne peut pas, dans `episodes.notComputable`.
 *
 * Partout, `null` veut dire INCONNU et jamais zéro : un rappel nul se lirait
 * comme « le modèle ne détecte rien », un rappel inconnu ne se lit pas du tout.
 */
export type MlAccuracy = {
  /** `ML_SCORING_ENABLED`. Faux par défaut — à distinguer d'un flux calme. */
  enabled: boolean
  /** Ce que le drapeau du modèle déclenche : `shadow` n'ouvre aucun ordre. */
  mode: 'shadow' | 'active'
  window: { from: string; to: string }
  /** `null` quand le sidecar n'a pas répondu : seuil et budget inconnus. */
  model: {
    version: string
    algorithm: string | null
    sensor: string | null
    threshold: number | null
    alertQuantile: number | null
    /** `1 - alertQuantile` : le budget de fausses alertes que le seuil VISAIT. */
    expectedAlertRate: number | null
    trainedOn: string | null
    provenanceWarning: string | null
    /** Prose du manifest. Trois épisodes synthétiques, PAS un rappel. */
    measuredDetection: Record<string, string> | null
    nTrainWindows: number | null
    nEvalWindows: number | null
  } | null
  sidecarReachable: boolean
  coverage: {
    totalWindows: number
    scoredWindows: number
    /** Amorçage : aucune baseline gelée, donc aucun score possible. */
    bootstrapWindows: number
    /** Scorables mais non scorées : le sidecar était injoignable. */
    unscoredWindows: number
    scoredRate: number | null
    byMode: { mode: string; windows: number }[]
  }
  versions: {
    /** `null` = fenêtres écrites pendant une panne du sidecar. */
    modelVersion: string | null
    scoredWindows: number
    alerts: number
    alertRate: number | null
    threshold: number | null
    machines: number
    firstWindow: string | null
    lastWindow: string | null
    scoreDistribution: {
      p50: number | null
      p90: number | null
      p99: number | null
      min: number | null
      max: number | null
      buckets: { from: number; to: number; count: number }[]
    }
  }[]
  alertRateByDay: { day: string; scored: number; alerts: number; alertRate: number | null }[]
  /**
   * Deux provenances, qui ne mesurent PAS la même chose : `metric = CURRENT`
   * = épisode ouvert par le détecteur à seuils (vérité terrain indépendante,
   * donne un rappel) · `ML_CURRENT` = ouvert par le modèle lui-même (retour
   * direct sur ses positifs, donne une précision).
   */
  episodes: {
    labelledEpisodes: number
    /** Ouverts mais sans réponse — à distinguer de « aucun épisode ». */
    pendingEpisodes: number
    rule: {
      labelled: number
      realFaults: number
      detectedByModel: number
      /** CONDITIONNEL au déclenchement de la règle. Voir `caveat`. */
      recall: number | null
      /** Signée : positive = le ML a parlé AVANT l'ouverture de l'épisode. */
      medianLeadTimeMin: number | null
      falseAlarms: number
      falseAlarmsAlsoFlagged: number
    }
    model: {
      labelled: number
      realFaults: number
      falseAlarms: number
      precision: number | null
    }
    /**
     * CALCULÉ par le serveur, pas écrit en dur : la précision sort de la liste
     * d'elle-même dès que des épisodes du modèle sont étiquetés.
     */
    notComputable: string[]
    caveat: string
  }
}

/**
 * Période d'état OUVERTE d'une machine — la catégorie fait autorité.
 *
 * `Machine.status` est écrasée toutes les 2 s par deux capteurs qui se courent
 * après ; la catégorie sort du registre à précédence et hystérésis, et elle
 * seule connaît `TELEMETRY_LOSS` et `SLEEP`.
 */
export type MachineStateSpan = {
  category: 'RUNNING' | 'IDLE' | 'ERROR' | 'PLANNED_STOP' | 'SLEEP' | 'TELEMETRY_LOSS'
  startedAt: string
  reasonSource?: string | null
  reasonCode?: string | null
}

/** Charge utile de l'événement socket `machine:state`. */
export type MachineStateEvent = MachineStateSpan & {
  machineId: string
  rawStatus: string
  previousCategory: MachineStateSpan['category'] | null
}

/**
 * Ce que le badge doit afficher : la catégorie si on la connaît, sinon la
 * colonne brute. Le repli couvre l'instant qui précède la première période.
 */
export const displayState = (
  m: { status: string; stateSpans?: MachineStateSpan[] | null },
  live?: MachineStateSpan | null,
): string => live?.category ?? m.stateSpans?.[0]?.category ?? m.status

/**
 * Demande de validation posée à un technicien (`GET /validation-requests`).
 * `targets` n'est renvoyé que par la vue société ; la file perso n'en a pas
 * besoin — tout y est adressé à l'appelant.
 */
export type ValidationRequest = {
  id: string
  kind: 'FAULT_REAL' | 'STOP_REASON'
  status: 'PENDING' | 'ANSWERED' | 'EXPIRED'
  metric: string
  windowStart: string
  windowEnd: string | null
  createdAt: string
  label: 'REAL_FAULT' | 'FALSE_ALARM' | 'PLANNED_MAINTENANCE' | null
  faultType: 'BearingWear' | 'OverCurrent' | 'SensorFailure' | 'PacketLoss' | null
  answer: string | null
  comment: string | null
  answeredAt: string | null
  machine?: { id: string; name: string; matricule?: string } | null
  answeredBy?: { id: string; name: string } | null
  targets?: { userId: string; reason?: string }[]
}
