import { describe, expect, it } from 'vitest';
import { toFilterOptions, toKnowledgeBody, toKnowledgeIntervention } from './knowledge.mapper';

describe('knowledge mapper', () => {
  it("envoie exactement les champs du schema Joi, nettoyes", () => {
    const body = toKnowledgeBody({
      errorCode: ' 4523 ',
      title: ' Force hors tolérance ',
      brand: '  ',
      machineType: 'Kappa 320',
      symptoms: ['Force basse', '  ', ' Pièce mal sertie '],
      causes: [],
      solutions: ['Réalignement'],
      partsNeeded: ['KOM-2345'],
      avgRepairTime: 12.6,
    });
    expect(Object.keys(body).sort()).toEqual(
      ['avgRepairTime', 'brand', 'causes', 'errorCode', 'machineType', 'partsNeeded', 'solutions', 'symptoms', 'title'],
    );
    expect(body).toMatchObject({
      errorCode: '4523',
      title: 'Force hors tolérance',
      brand: null,
      symptoms: ['Force basse', 'Pièce mal sertie'],
      avgRepairTime: 13,
    });
  });

  it('garde un temps moyen absent a null', () => {
    const body = toKnowledgeBody({
      errorCode: 'E1', title: 'T', brand: null, machineType: null,
      symptoms: [], causes: [], solutions: [], partsNeeded: [], avgRepairTime: null,
    });
    expect(body.avgRepairTime).toBeNull();
  });

  it('dedoublonne et trie les options de filtre', () => {
    expect(
      toFilterOptions([
        { brand: 'KOMAX', machineType: 'Kappa' },
        { brand: 'KOMAX', machineType: 'Alpha' },
        { brand: null, machineType: null },
      ]),
    ).toEqual({ brands: ['KOMAX'], machineTypes: ['Alpha', 'Kappa'] });
  });

  it("calcule la duree d'intervention et retombe sur actionTaken", () => {
    const intervention = toKnowledgeIntervention({
      id: 'r1',
      createdAt: '2026-09-29T10:00:00Z',
      resolvedAt: '2026-09-29T10:45:00Z',
      report: 'ok',
      reportImages: null,
      reportAudio: null,
      actionTaken: 'REPLACED',
      verificationStatus: 'PASSED',
      sensorSnapshot: null,
    });
    expect(intervention.durationMinutes).toBe(45);
    expect(intervention.action).toBe('REPLACED');
    expect(intervention.verified).toBe(true);
    expect(intervention.images).toEqual([]);
  });
});
