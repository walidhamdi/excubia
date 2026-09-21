import type { MachineStatus } from './machine.model';

export interface MachineDto {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly brand: string;
  readonly line: string | null;
  readonly zone: string;
  readonly status: MachineStatus;
  readonly matricule: string;
  readonly lastKnownIp: string | null;
  readonly companyId: string;
  readonly zoneId: string | null;
  readonly assignedZone?: { readonly id: string; readonly name: string } | null;
  readonly technicians?: readonly {
    readonly technician: { readonly id: string; readonly name: string; readonly email: string };
  }[];
}

export interface AssignedTechnicianDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly assignedAt: string;
}
