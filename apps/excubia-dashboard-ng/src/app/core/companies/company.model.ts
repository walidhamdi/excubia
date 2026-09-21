/** Societe cliente (usine) — le tenant racine. */
export interface Company {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  /** Secret a configurer sur les Jetson de cette societe pour leur enrolement. */
  readonly enrollmentToken: string;
  readonly isActive: boolean;
  readonly counts: {
    readonly users: number;
    readonly zones: number;
    readonly machines: number;
  };
}

/** Ce que le serveur cree : la societe ET son premier administrateur. */
export interface CompanyCreated {
  readonly company: Company;
  readonly admin: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
  };
}

export interface CreateCompanyCommand {
  readonly name: string;
  readonly admin: {
    readonly name: string;
    readonly email: string;
    readonly password: string;
  };
}
