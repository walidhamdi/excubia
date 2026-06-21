export type Machine = {
  id: string; name: string; brand: string; type: string; zone: string; line: string; status: string; config: any; createdAt: string;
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

export type User = {
  id: string; name: string; email: string; phone: string; role: string; zone: string; skills: string[]; isActive: boolean
}

export type Ticket = {
  id: string; status: string; priority: string; description: string; errorCode: string; createdAt: string;
  machine: Machine; assignedTo: User | null; verificationStatus: string | null; inconsistencyDetected: boolean;
  report: string | null; actionTaken: string | null; resolvedAt: string | null; closedAt: string | null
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
