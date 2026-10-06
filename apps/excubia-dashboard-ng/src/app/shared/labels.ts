/**
 * Libelles et severites d'affichage des enumerations serveur.
 *
 * Un seul endroit : un statut s'affiche avec le meme mot et la meme couleur
 * sur toutes les pages. Les valeurs inconnues (enum serveur plus recente)
 * retombent sur la valeur brute, en gris — jamais d'exception.
 */
export type TagSeverity = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

export interface Presentation {
  readonly label: string;
  readonly severity: TagSeverity;
}

type Table = Readonly<Record<string, Presentation>>;

/** `Machine.status` */
export const MACHINE_STATUS: Table = {
  RUNNING: { label: 'En marche', severity: 'success' },
  IDLE: { label: 'Au repos', severity: 'info' },
  ERROR: { label: 'En défaut', severity: 'danger' },
  OFF: { label: 'Arrêtée', severity: 'secondary' },
  MAINTENANCE: { label: 'Maintenance', severity: 'warn' },
  PLANNED_STOP: { label: 'Arrêt planifié', severity: 'warn' },
};

/** `MachineStateSpan.category` — l'etat mesure, plus riche que `status`. */
export const STATE_CATEGORY: Table = {
  RUNNING: { label: 'En marche', severity: 'success' },
  IDLE: { label: 'Au repos', severity: 'info' },
  ERROR: { label: 'En défaut', severity: 'danger' },
  PLANNED_STOP: { label: 'Arrêt planifié', severity: 'warn' },
  SLEEP: { label: 'En veille', severity: 'secondary' },
  TELEMETRY_LOSS: { label: 'Télémétrie perdue', severity: 'contrast' },
};

/** `RepairOrder.status` */
export const TICKET_STATUS: Table = {
  OPEN: { label: 'Ouvert', severity: 'danger' },
  ASSIGNED: { label: 'Affecté', severity: 'warn' },
  IN_PROGRESS: { label: 'En cours', severity: 'info' },
  RESOLVED: { label: 'Résolu', severity: 'success' },
  VERIFIED: { label: 'Vérifié', severity: 'success' },
  CLOSED: { label: 'Clôturé', severity: 'secondary' },
  REOPENED: { label: 'Rouvert', severity: 'danger' },
};

/** Statuts d'un ordre encore a traiter. */
export const OPEN_TICKET_STATUSES: readonly string[] = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'];

/** Statuts d'un ordre que personne n'a encore pris en charge — pastille du menu. */
export const UNTAKEN_TICKET_STATUSES: readonly string[] = ['OPEN', 'REOPENED'];

/** `Priority` */
export const PRIORITY: Table = {
  LOW: { label: 'Basse', severity: 'secondary' },
  MEDIUM: { label: 'Moyenne', severity: 'info' },
  HIGH: { label: 'Haute', severity: 'warn' },
  CRITICAL: { label: 'Critique', severity: 'danger' },
};

export const PRIORITY_ORDER: readonly string[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** `ValidationRequest.status` */
export const VALIDATION_STATUS: Table = {
  PENDING: { label: 'En attente', severity: 'warn' },
  ANSWERED: { label: 'Répondue', severity: 'success' },
  EXPIRED: { label: 'Expirée', severity: 'secondary' },
};

/** `Machine.learningMode` */
export const LEARNING_MODE: Table = {
  SHADOW: { label: 'Observation', severity: 'secondary' },
  VALIDATION: { label: 'Validation', severity: 'info' },
  ACTIVE: { label: 'Actif', severity: 'success' },
};

export const TABLES = {
  machine: MACHINE_STATUS,
  state: STATE_CATEGORY,
  ticket: TICKET_STATUS,
  priority: PRIORITY,
  validation: VALIDATION_STATUS,
  learning: LEARNING_MODE,
} as const;

export type PresentationKind = keyof typeof TABLES;

export const present = (kind: PresentationKind, value: string | null | undefined): Presentation =>
  (value && TABLES[kind][value]) || { label: value ?? '—', severity: 'secondary' };

/** Options de liste deroulante `{ label, value }` d'une table. */
export const optionsOf = (kind: PresentationKind): { label: string; value: string }[] =>
  Object.entries(TABLES[kind]).map(([value, p]) => ({ label: p.label, value }));
