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
  readonly maxAttempts?: number | null;
  readonly remindPrevious?: boolean | null;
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
  readonly maxAttempts: number;
  readonly remindPrevious: boolean;
  readonly channels: readonly string[];
  readonly userIds: readonly string[];
}

export interface RuleBodyDto {
  readonly name: string;
  readonly machineId: string | null;
  readonly zone: string | null;
  readonly brand: string | null;
  readonly machineType: string | null;
  /** `null` efface la priorite d'une regle existante. */
  readonly priority: string | null;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly levels: readonly RuleLevelBodyDto[];
  /** Creation seulement, et seulement pour un SUPER_ADMIN. */
  readonly companyId?: string;
}

interface PersonDto {
  readonly id: string;
  readonly name: string;
}

/** Une ligne d'historique de `GET /escalation/tickets/:id/status`. */
export type EscalationTimelineDto =
  | {
      readonly at: string;
      readonly type: 'ALERT' | 'REMINDER' | 'RELAUNCH';
      readonly level: number | null;
      readonly levelName: string;
      readonly attempt: number;
      readonly users: readonly (PersonDto & { readonly responded: boolean })[];
    }
  | {
      readonly at: string;
      readonly type: 'DECLINED' | 'ACKNOWLEDGED' | 'RELAUNCHED' | 'PAUSED' | 'RESUMED' | 'EXHAUSTED';
      readonly level: number | null;
      readonly by: PersonDto | null;
    };

/** `GET /escalation/tickets/:id/status` — etat de l'echelle d'un ordre. */
export interface EscalationStatusDto {
  readonly repairOrderId: string;
  readonly status: string;
  readonly startedAt: string;
  readonly minutesWithoutResponse: number | null;
  readonly currentLevel: number | null;
  readonly currentLevelName: string | null;
  readonly attempt: number;
  readonly maxAttempts: number | null;
  readonly nextAt: string | null;
  readonly pausedAt: string | null;
  readonly acknowledgedAt: string | null;
  readonly acknowledgedBy: PersonDto | null;
  readonly exhaustedAt: string | null;
  readonly acceptedAt: string | null;
  readonly acceptedBy: PersonDto | null;
  readonly levels: readonly {
    readonly index: number;
    readonly name: string;
    readonly delayMinutes: number;
    readonly maxAttempts: number;
    readonly users: readonly (PersonDto & { readonly declined: boolean })[];
  }[];
  readonly timeline: readonly EscalationTimelineDto[];
}
