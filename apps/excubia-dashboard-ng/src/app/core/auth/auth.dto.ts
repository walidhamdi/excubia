import type { Role } from '@core/models/role.model';

/** Formes brutes renvoyees par l'API. Elles ne quittent jamais cette couche. */

export interface CompanyRefDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

export interface AuthenticatedUserDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
  readonly zone: string | null;
  readonly skills: readonly string[];
  readonly companyId: string | null;
  readonly company: CompanyRefDto | null;
}

export interface LoginResponseDto {
  readonly token: string;
  readonly user: AuthenticatedUserDto;
}

export interface LoginRequestDto {
  readonly email: string;
  readonly password: string;
}
