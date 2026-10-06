/** Canaux de notification connus du serveur (champ libre cote API, liste fermee cote interface). */
export const ESCALATION_CHANNELS = ['push', 'sms', 'email', 'call'] as const;

export const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  push: 'Push',
  sms: 'SMS',
  email: 'E-mail',
  call: 'Appel',
};

export interface EscalationLevel {
  readonly id: string;
  readonly ruleId: string;
  readonly name: string;
  /** Rang dans l'echelle (1 = premier prevenu). */
  readonly level: number;
  /** Attente d'une reponse apres CHAQUE alerte de ce niveau. */
  readonly delayMinutes: number;
  /** Nombre d'alertes de ce niveau avant de passer au suivant. */
  readonly maxAttempts: number;
  /** Chaque alerte relance aussi les niveaux precedents. */
  readonly remindPrevious: boolean;
  /** Normalises en minuscules : d'anciens niveaux portent `SMS`. */
  readonly channels: readonly string[];
  readonly userIds: readonly string[];
  /** Un autre niveau de la meme regle porte le meme rang : ordre indefini. */
  readonly duplicateRank: boolean;
}

export interface EscalationRule {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly machineId: string | null;
  readonly zone: string | null;
  readonly machineType: string | null;
  readonly brand: string | null;
  readonly priority: string | null;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  /** Tries par rang puis par creation, comme le serveur. */
  readonly levels: readonly EscalationLevel[];
}

export type CoverageStatus = 'ok' | 'fallback' | 'missing';

export interface CoverageRow {
  readonly machineId: string;
  readonly machine: string;
  readonly zone: string | null;
  readonly company: string | null;
  readonly eventCount: number;
  readonly rule: string | null;
  readonly status: CoverageStatus;
}

export interface CoverageReport {
  readonly machines: readonly CoverageRow[];
  readonly total: number;
  readonly missing: number;
  /** Sans politique ET emettant de la telemetrie : le cas reellement urgent. */
  readonly missingAndActive: number;
  /** Sans politique et silencieuses. */
  readonly missingSilent: number;
  readonly fallbackOnly: number;
}

/** Compte proposable comme destinataire d'un niveau. */
export interface Recipient {
  readonly id: string;
  readonly name: string;
  readonly zoneLabels: readonly string[];
}

export interface LevelDraft {
  /** Absent = niveau a creer. */
  readonly id?: string;
  readonly name: string;
  readonly delayMinutes: number;
  readonly maxAttempts: number;
  readonly remindPrevious: boolean;
  readonly channels: readonly string[];
  readonly userIds: readonly string[];
}

/** Creation / modification d'une regle, niveaux compris (une seule transaction serveur). */
export interface SaveRuleCommand {
  readonly name: string;
  readonly machineId: string | null;
  readonly zone: string | null;
  readonly brand: string | null;
  readonly machineType: string | null;
  readonly priority: string | null;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  /** Dans l'ordre d'escalade : le rang est la position. */
  readonly levels: readonly LevelDraft[];
}

export interface CreateRuleCommand extends SaveRuleCommand {
  /** Exige du SUPER_ADMIN, ignore pour les autres roles. */
  readonly companyId: string | null;
}

export interface LevelCommand {
  readonly name: string;
  readonly level: number;
  readonly delayMinutes: number;
  readonly maxAttempts: number;
  readonly remindPrevious: boolean;
  readonly channels: readonly string[];
  readonly userIds: readonly string[];
}

export interface AddLevelCommand extends LevelCommand {
  readonly ruleId: string;
}

/** « immédiat » plutôt que « après 0 min » : c'est ce qu'on veut lire. */
export const formatDelay = (minutes: number): string => {
  if (minutes <= 0) return 'immédiat';
  if (minutes < 60) return `après ${minutes} min`;
  if (minutes % 60 === 0) return `après ${minutes / 60} h`;
  return `après ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** « 10 min », « 1 h 30 min » — une duree, sans le « après » de `formatDelay`. */
export const formatDuration = (minutes: number): string => {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/**
 * L'echelle en une ligne : « Techniciens → 10 min → Contrôleur ×3 (toutes les
 * 10 min) → Directeur ». Chaque fleche est l'attente sans reponse avant
 * l'etape suivante.
 */
export const describeLadder = (
  levels: readonly Pick<LevelDraft, 'name' | 'delayMinutes' | 'maxAttempts'>[],
): string =>
  levels
    .map((level, index) => {
      const name = level.name.trim() || `Niveau ${index + 1}`;
      const attempts = Math.max(1, level.maxAttempts);
      const step =
        attempts > 1 ? `${name} ×${attempts} (toutes les ${formatDuration(level.delayMinutes)})` : name;
      return index < levels.length - 1 && attempts === 1
        ? `${step} → ${formatDuration(level.delayMinutes)}`
        : step;
    })
    .join(' → ');

/** Etat de l'echelle d'un ordre — panneau du detail d'ordre. */
export type EscalationPhase = 'running' | 'paused' | 'acknowledged' | 'accepted' | 'exhausted' | 'idle';

export interface EscalationLadderLevel {
  readonly index: number;
  readonly name: string;
  readonly delayMinutes: number;
  readonly maxAttempts: number;
  readonly recipients: readonly { readonly id: string; readonly name: string; readonly declined: boolean }[];
}

export interface EscalationStep {
  /** ISO. */
  readonly at: string;
  readonly type:
    | 'ALERT'
    | 'REMINDER'
    | 'RELAUNCH'
    | 'DECLINED'
    | 'ACKNOWLEDGED'
    | 'RELAUNCHED'
    | 'PAUSED'
    | 'RESUMED'
    | 'EXHAUSTED';
  readonly level: number | null;
  readonly levelName: string | null;
  readonly attempt: number | null;
  /** Destinataires d'un envoi, ou auteur d'un geste. */
  readonly people: readonly { readonly name: string; readonly responded: boolean }[];
}

export interface EscalationStatus {
  readonly orderId: string;
  readonly phase: EscalationPhase;
  readonly minutesWithoutResponse: number | null;
  readonly currentLevel: number | null;
  readonly currentLevelName: string | null;
  readonly attempt: number;
  readonly maxAttempts: number | null;
  /** ISO — prochaine etape si l'echelle tourne. */
  readonly nextAt: string | null;
  readonly acknowledgedBy: string | null;
  readonly acknowledgedAt: string | null;
  readonly acceptedBy: string | null;
  readonly levels: readonly EscalationLadderLevel[];
  readonly steps: readonly EscalationStep[];
}
