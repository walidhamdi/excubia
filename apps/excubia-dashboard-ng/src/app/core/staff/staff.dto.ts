import type { Role } from '@core/models/role.model';

export interface StaffMemberDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly role: Role;
  readonly zone: string | null;
  readonly skills: readonly string[];
  readonly isActive: boolean;
  readonly companyId: string | null;
}
