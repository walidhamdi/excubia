import { describe, expect, it } from 'vitest';
import { toEscalationStatus } from '@domain/escalation/escalation.mapper';
import type { EscalationStatusDto } from '@domain/escalation/escalation.dto';
import { currentStepLabel, escalationBadge, escalationTimeline, waitingLabel } from './escalation-panel-view';

const dto: EscalationStatusDto = {
  repairOrderId: 'ro1',
  status: 'OPEN',
  startedAt: '2026-10-06T08:00:00Z',
  minutesWithoutResponse: 25,
  currentLevel: 2,
  currentLevelName: 'Contrôleur',
  attempt: 2,
  maxAttempts: 3,
  nextAt: '2026-10-06T08:30:00Z',
  pausedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  exhaustedAt: null,
  acceptedAt: null,
  acceptedBy: null,
  levels: [
    { index: 1, name: 'Techniciens', delayMinutes: 10, maxAttempts: 1, users: [{ id: 't1', name: 'Ali', declined: true }] },
    { index: 2, name: 'Contrôleur', delayMinutes: 10, maxAttempts: 3, users: [{ id: 'c1', name: 'Sami', declined: false }] },
  ],
  timeline: [
    { at: '2026-10-06T08:00:00Z', type: 'ALERT', level: 1, levelName: 'Techniciens', attempt: 1, users: [{ id: 't1', name: 'Ali', responded: false }] },
    { at: '2026-10-06T08:05:00Z', type: 'DECLINED', level: 1, by: { id: 't1', name: 'Ali' } },
    { at: '2026-10-06T08:10:00Z', type: 'REMINDER', level: 1, levelName: 'Techniciens', attempt: 1, users: [{ id: 't1', name: 'Ali', responded: false }] },
  ],
};

describe('panneau d escalade', () => {
  it('resume le niveau courant et l attente', () => {
    const status = toEscalationStatus(dto);
    expect(status.phase).toBe('running');
    expect(escalationBadge(status).label).toBe('Escalade en cours');
    expect(currentStepLabel(status)).toBe('Niveau 2 · Contrôleur — alerte 2/3');
    expect(waitingLabel(status)).toBe('Sans prise en charge depuis 25 min');
  });

  it('nomme celui qui a pris la main', () => {
    const status = toEscalationStatus({ ...dto, acknowledgedAt: '2026-10-06T08:20:00Z', acknowledgedBy: { id: 'c1', name: 'Sami' } });
    expect(status.phase).toBe('acknowledged');
    expect(escalationBadge(status).label).toBe('Pris en main par Sami');
  });

  it('pris en charge par un technicien : plus d attente affichee', () => {
    const status = toEscalationStatus({ ...dto, status: 'IN_PROGRESS', acceptedAt: '2026-10-06T08:20:00Z', acceptedBy: { id: 't2', name: 'Karim' } });
    expect(escalationBadge(status).label).toBe('Pris en charge par Karim');
    expect(waitingLabel(status)).toBeNull();
  });

  it('libelle l historique en francais', () => {
    const entries = escalationTimeline(toEscalationStatus(dto));
    expect(entries.map((e) => e.label)).toEqual([
      'Alerte 1 — niveau 1 (Techniciens)',
      'Ali ne peut pas intervenir',
      'Rappel « toujours sans réponse » — niveau 1 (Techniciens)',
    ]);
    expect(entries[0]?.detail).toBe('→ Ali');
  });
});
