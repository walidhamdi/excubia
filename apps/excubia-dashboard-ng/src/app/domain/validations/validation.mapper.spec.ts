import { describe, expect, it } from 'vitest';
import { answerText, toAnswerBody, toValidationRequest } from './validation.mapper';

describe('answerText', () => {
  it('prefere l etiquette et y joint le type de panne', () => {
    expect(answerText({ status: 'ANSWERED', label: 'REAL_FAULT', faultType: 'BearingWear', answer: 'REAL' })).toBe(
      'Panne réelle — Usure roulement',
    );
  });

  it('retombe sur la reponse STOP_REASON ou historique, puis sur la valeur brute', () => {
    expect(answerText({ status: 'ANSWERED', answer: 'SHIFT_END' })).toBe('Fin de poste');
    expect(answerText({ status: 'ANSWERED', answer: 'REAL' })).toBe('Panne réelle');
    expect(answerText({ status: 'ANSWERED', answer: 'NOUVEAU' })).toBe('NOUVEAU');
    expect(answerText({ status: 'PENDING' })).toBeNull();
  });
});

describe('toValidationRequest', () => {
  it('distingue une projection sans destinataires d une liste vide', () => {
    const base = {
      id: 'v1',
      kind: 'FAULT_REAL',
      status: 'PENDING',
      metric: 'VIBRATION',
      windowStart: '2026-09-01T10:00:00Z',
      windowEnd: null,
      createdAt: '2026-09-01T10:00:00Z',
      machine: { id: 'm1', name: 'PRESSE-07' },
    };
    expect(toValidationRequest(base).targetUserIds).toBeNull();
    expect(toValidationRequest({ ...base, targets: [] }).targetUserIds).toEqual([]);
    expect(toValidationRequest({ ...base, targets: [{ userId: 'u1' }] }).targetUserIds).toEqual(['u1']);
  });
});

describe('toAnswerBody', () => {
  it('n envoie le type de panne qu avec REAL_FAULT et jamais de commentaire vide', () => {
    expect(toAnswerBody({ kind: 'FAULT_REAL', label: 'FALSE_ALARM', faultType: 'OverCurrent', comment: ' ' })).toEqual({
      label: 'FALSE_ALARM',
    });
    expect(toAnswerBody({ kind: 'FAULT_REAL', label: 'REAL_FAULT', faultType: 'OverCurrent', comment: ' vu ' })).toEqual({
      label: 'REAL_FAULT',
      faultType: 'OverCurrent',
      comment: 'vu',
    });
    expect(toAnswerBody({ kind: 'STOP_REASON', answer: 'OTHER', comment: '' })).toEqual({ answer: 'OTHER' });
  });
});
