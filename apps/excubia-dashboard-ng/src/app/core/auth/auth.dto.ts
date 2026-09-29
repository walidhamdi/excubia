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
  readonly roleId: string | null;
  readonly roleName: string | null;
  /** Permissions effectives du role (DB). Unique base des decisions d'affichage. */
  readonly permissions: readonly string[];
}

export interface LoginResponseDto {
  readonly token: string;
  /** Absent sur un serveur anterieur au lot refresh : le client degrade. */
  readonly refreshToken?: string;
  readonly user: AuthenticatedUserDto;
}

/** `POST /auth/refresh` — le refresh token CHANGE a chaque usage. */
export interface RefreshResponseDto {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export interface LoginRequestDto {
  readonly email: string;
  readonly password: string;
}
