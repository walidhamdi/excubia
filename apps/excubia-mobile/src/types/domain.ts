export type User = { id: string; name: string; email: string; role: string; zone: string; skills: string[] }

export type Machine = {
  id: string; name: string; brand: string; type: string; zone: string; line: string; status: string;
  sleepMode?: boolean;
  sleepReason?: string | null;
  sleepStartedAt?: string | null;
  sleepExpectedEndAt?: string | null;
  sleepDurationMinutes?: number | null;
  sleepAutoWake?: boolean;
}

export type Ticket = {
  id: string; status: string; priority: string; description: string; errorCode: string;
  createdAt: string; machine: Machine; assignedTo: User | null; escalations?: { userId: string | null }[]; report: string | null;
  inconsistencyDetected: boolean; verificationStatus: string | null
}

export type Person = { id: string; name: string }

/** Une ligne de l'historique d'alerte : un envoi groupé, ou un geste. */
export type EscalationTimelineEntry =
  | {
      at: string; type: 'ALERT' | 'REMINDER' | 'RELAUNCH'; level: number | null; levelName: string; attempt: number
      users: (Person & { responded: boolean })[]
    }
  | {
      at: string; type: 'DECLINED' | 'ACKNOWLEDGED' | 'RELAUNCHED' | 'PAUSED' | 'RESUMED' | 'EXHAUSTED'
      level: number | null; by: Person | null
    }

/** `GET /escalation/tickets/:id/status` */
export type EscalationStatus = {
  repairOrderId: string; status: string; priority: string; description: string | null
  machine: { id: string; name: string; zone: string }
  startedAt: string; minutesWithoutResponse: number | null
  currentLevel: number | null; currentLevelName: string | null
  attempt: number; maxAttempts: number | null; nextAt: string | null
  pausedAt: string | null; exhaustedAt: string | null
  acknowledgedAt: string | null; acknowledgedBy: Person | null
  acceptedAt: string | null; acceptedBy: Person | null
  /** Plus haut niveau de l'échelle où je figure (0 = aucun). */
  myLevel: number
  canDecline: boolean; canAcknowledge: boolean; canRelaunch: boolean
  levels: { index: number; name: string; delayMinutes: number; maxAttempts: number; users: (Person & { declined: boolean })[] }[]
  timeline: EscalationTimelineEntry[]
}

/** `GET /escalation/tickets/mine` — les alertes escaladées jusqu'à moi. */
export type EscalationSummary = {
  repairOrderId: string; description: string | null; priority: string; createdAt: string
  machine: { id: string; name: string; zone: string }
  currentLevel: number; currentLevelName: string | null; attempt: number; maxAttempts: number
  minutesWithoutResponse: number
  acknowledgedAt: string | null; acknowledgedBy: Person | null; exhaustedAt: string | null
}
