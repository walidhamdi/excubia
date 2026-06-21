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
  createdAt: string; machine: Machine; assignedTo: User | null; report: string | null;
  inconsistencyDetected: boolean; verificationStatus: string | null
}
