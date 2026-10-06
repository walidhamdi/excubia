import { formatDuration } from '@domain/escalation/escalation.model';
import type { EscalationStatus, EscalationStep } from '@domain/escalation/escalation.model';
import type { TimelineEntry } from './repair-order-view';

/**
 * Libelles du panneau d'escalade, en fonctions pures (testees sans composant).
 */

export interface EscalationBadge {
  readonly label: string;
  readonly severity: 'info' | 'warn' | 'danger' | 'success' | 'secondary';
}

export const escalationBadge = (status: EscalationStatus): EscalationBadge => {
  switch (status.phase) {
    case 'running':
      return { label: 'Escalade en cours', severity: 'warn' };
    case 'paused':
      return { label: 'En pause (arrêt planifié / veille)', severity: 'secondary' };
    case 'acknowledged':
      return { label: `Pris en main par ${status.acknowledgedBy ?? 'un responsable'}`, severity: 'info' };
    case 'accepted':
      return { label: `Pris en charge par ${status.acceptedBy ?? 'un technicien'}`, severity: 'success' };
    case 'exhausted':
      return { label: 'Escalade épuisée — personne n’a répondu', severity: 'danger' };
    default:
      return { label: 'Escalade terminée', severity: 'secondary' };
  }
};

/** « Contrôleur — alerte 2/3 ». */
export const currentStepLabel = (status: EscalationStatus): string | null => {
  if (!status.currentLevel) return null;
  const name = status.currentLevelName ?? `Niveau ${status.currentLevel}`;
  return `Niveau ${status.currentLevel} · ${name} — alerte ${status.attempt}/${status.maxAttempts ?? 1}`;
};

export const waitingLabel = (status: EscalationStatus): string | null =>
  status.minutesWithoutResponse === null || status.phase === 'accepted'
    ? null
    : `Sans prise en charge depuis ${formatDuration(status.minutesWithoutResponse)}`;

const names = (step: EscalationStep): string => step.people.map((person) => person.name).join(', ') || 'personne';
const levelOf = (step: EscalationStep): string =>
  step.level !== null ? `niveau ${step.level}${step.levelName ? ` (${step.levelName})` : ''}` : 'escalade';

const STEP_VIEW: Record<EscalationStep['type'], (step: EscalationStep) => Omit<TimelineEntry, 'key' | 'at'>> = {
  ALERT: (step) => ({
    icon: 'pi pi-megaphone',
    label: `Alerte ${step.attempt ?? 1} — ${levelOf(step)}`,
    detail: `→ ${names(step)}`,
    tone: (step.level ?? 1) >= 3 ? 'danger' : 'warn',
  }),
  REMINDER: (step) => ({
    icon: 'pi pi-replay',
    label: `Rappel « toujours sans réponse » — ${levelOf(step)}`,
    detail: `→ ${names(step)}`,
    tone: 'neutral',
  }),
  RELAUNCH: (step) => ({
    icon: 'pi pi-replay',
    label: 'Techniciens relancés',
    detail: `→ ${names(step)}`,
    tone: 'warn',
  }),
  RELAUNCHED: (step) => ({ icon: 'pi pi-bell', label: `Relance demandée par ${names(step)}`, detail: null, tone: 'info' }),
  DECLINED: (step) => ({ icon: 'pi pi-ban', label: `${names(step)} ne peut pas intervenir`, detail: null, tone: 'warn' }),
  ACKNOWLEDGED: (step) => ({ icon: 'pi pi-shield', label: `${names(step)} s'en occupe`, detail: null, tone: 'info' }),
  PAUSED: () => ({ icon: 'pi pi-pause', label: 'Escalade en pause', detail: 'Arrêt planifié ou veille.', tone: 'neutral' }),
  RESUMED: () => ({ icon: 'pi pi-play', label: 'Escalade reprise', detail: null, tone: 'neutral' }),
  EXHAUSTED: () => ({
    icon: 'pi pi-exclamation-triangle',
    label: 'Escalade épuisée',
    detail: 'Tous les niveaux ont été alertés sans réponse.',
    tone: 'danger',
  }),
};

export const escalationTimeline = (status: EscalationStatus): readonly TimelineEntry[] =>
  status.steps.map((step, index) => ({ key: `step-${index}`, at: step.at, ...STEP_VIEW[step.type](step) }));
