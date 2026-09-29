import { describe, expect, it } from 'vitest';
import type { ValidationRequest } from '@domain/validations/validation.model';
import { countByStatus, filterByTab, isAnswerable } from './validation-view';

const request = (patch: Partial<ValidationRequest> = {}): ValidationRequest => ({
  id: 'v',
  kind: 'FAULT_REAL',
  status: 'PENDING',
  metric: 'CURRENT',
  windowStart: '2026-09-01T00:00:00Z',
  windowEnd: null,
  createdAt: '2026-09-01T00:00:00Z',
  machineId: 'm',
  machineName: 'M',
  answerText: null,
  comment: null,
  answeredAt: null,
  answeredByName: null,
  targetUserIds: ['me'],
  ...patch,
});

describe('isAnswerable', () => {
  const mine = { companyView: false, canAnswer: true, userId: 'me' };
  const company = { companyView: true, canAnswer: true, userId: 'me' };

  it('dans ma file, toute demande en attente est a moi', () => {
    expect(isAnswerable(request({ targetUserIds: null }), mine)).toBe(true);
  });

  it('dans la vue societe, il faut etre destinataire', () => {
    expect(isAnswerable(request(), company)).toBe(true);
    expect(isAnswerable(request({ targetUserIds: ['other'] }), company)).toBe(false);
    expect(isAnswerable(request({ targetUserIds: null }), company)).toBe(false);
  });

  it('jamais sans la permission, ni sur une demande close', () => {
    expect(isAnswerable(request(), { ...mine, canAnswer: false })).toBe(false);
    expect(isAnswerable(request({ status: 'ANSWERED' }), mine)).toBe(false);
    expect(isAnswerable(request({ status: 'EXPIRED' }), mine)).toBe(false);
  });
});

describe('onglets', () => {
  const list = [request({ id: 'a' }), request({ id: 'b', status: 'ANSWERED' }), request({ id: 'c', status: 'EXPIRED' })];

  it('compte par statut, et le total', () => {
    expect(countByStatus(list)).toEqual({ PENDING: 1, ANSWERED: 1, EXPIRED: 1, ALL: 3 });
  });

  it('filtre par onglet', () => {
    expect(filterByTab(list, 'ANSWERED').map((r) => r.id)).toEqual(['b']);
    expect(filterByTab(list, 'ALL')).toHaveLength(3);
  });
});
