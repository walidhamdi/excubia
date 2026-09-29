/** `EscalationLevelUser` — simple ligne de jointure, sans relation `user` incluse. */
export interface EscalationLevelUserDto {
  readonly id: string;
  readonly levelId: string;
  readonly userId: string;
}

export interface EscalationLevelDto {
  readonly id: string;
  readonly ruleId: string;
  readonly name: string;
  readonly level: number;
  readonly delayMinutes: number;
  readonly channels?: readonly string[] | null;
  readonly createdAt?: string;
  readonly users?: readonly EscalationLevelUserDto[];
}

/** `GET /escalation/rules` — regles de la societe, niveaux et destinataires inclus. */
export interface EscalationRuleDto {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly machineId?: string | null;
  readonly zone: string | null;
  readonly machineType: string | null;
  readonly brand: string | null;
  readonly priority: string | null;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly createdAt?: string;
  readonly levels?: readonly EscalationLevelDto[];
}

/** `GET /escalation/coverage` */
export interface CoverageRowDto {
  readonly machineId: string;
  readonly machine: string;
  readonly zone: string | null;
  readonly company: string | null;
  readonly eventCount: number;
  readonly rule: string | null;
  readonly status: 'ok' | 'fallback' | 'missing';
}

export interface CoverageDto {
  readonly machines: readonly CoverageRowDto[];
  readonly total: number;
  readonly missing: number;
  readonly missingAndActive: number;
  readonly fallbackOnly: number;
}

/** Sous-ensemble de `GET /users` utile au choix des destinataires. */
export interface RecipientDto {
  readonly id: string;
  readonly name: string;
  readonly email?: string | null;
  /** Libelles de zones separes par des virgules (heritage du modele). */
  readonly zone?: string | null;
}

/** Corps de `POST/PUT /escalation/rules` — exactement les cles du schema Joi. */
export interface RuleLevelBodyDto {
  readonly id?: string;
  readonly name: string;
  readonly level: number;
  readonly delayMinutes: number;
  readonly channels: readonly string[];
  readonly userIds: readonly string[];
}

export interface RuleBodyDto {
  readonly name: string;
  readonly machineId: string | null;
  readonly zone: string | null;
  readonly brand: string | null;
  readonly machineType: string | null;
  readonly priority?: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly levels: readonly RuleLevelBodyDto[];
  /** Creation seulement, et seulement pour un SUPER_ADMIN. */
  readonly companyId?: string;
}
