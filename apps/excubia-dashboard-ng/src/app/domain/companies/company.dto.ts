export interface CompanyDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly enrollmentToken: string;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly _count?: {
    readonly users: number;
    readonly zones: number;
    readonly machines: number;
  };
}

export interface CompanyCreatedDto {
  readonly company: CompanyDto;
  readonly admin: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly role: string;
    readonly companyId: string;
  };
}

/** Reponse de `POST /companies/:id/rotate-enrollment-token` : projection reduite. */
export interface RotatedEnrollmentTokenDto {
  readonly id: string;
  readonly slug: string;
  readonly enrollmentToken: string;
}
