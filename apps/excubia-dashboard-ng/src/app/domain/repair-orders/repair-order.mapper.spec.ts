import { describe, expect, it } from 'vitest';
import type { RepairOrderDto } from './repair-order.dto';
import type { KnowledgeSuggestion, PreviousFix } from './repair-order.model';
import {
  orderDurations,
  pickKnowledgeSuggestion,
  previousFixesFor,
  toRepairOrder,
  toResolveBody,
  toSensorSnapshot,
} from './repair-order.mapper';

const dto: RepairOrderDto = {
  id: 'o1',
  machineId: 'm1',
  status: 'OPEN',
  priority: 'HIGH',
  createdAt: '2026-09-29T10:00:00.000Z',
};

describe('toRepairOrder', () => {
  it('expose des champs toujours presents quand la projection est minimale', () => {
    const order = toRepairOrder(dto);
    expect(order.machine).toBeNull();
    expect(order.machineName).toBe('—');
    expect(order.assignee).toBeNull();
    expect(order.photos).toEqual([]);
    expect(order.audioUrl).toBeNull();
    expect(order.priorityRank).toBe(2);
    expect(order.sensorSnapshot).toBeNull();
  });

  it('aplatit la machine, l affecte et le composant historique', () => {
    const order = toRepairOrder({
      ...dto,
      machine: { id: 'm1', name: 'PRESSE-07', zone: 'Atelier A' },
      assignedTo: { id: 'u1', name: 'Ali', role: 'TECHNICIAN' },
      feedbackSubcategory: 'Motor',
      reportAudio: '',
    });
    expect(order.machineName).toBe('PRESSE-07');
    expect(order.zone).toBe('Atelier A');
    expect(order.assigneeName).toBe('Ali');
    expect(order.component).toBe('Motor');
    expect(order.audioUrl).toBeNull();
  });
});

describe('toSensorSnapshot', () => {
  it('construit une serie par capteur a l instant de MESURE, pas d ingestion', () => {
    const snapshot = toSensorSnapshot({
      triggerType: 'CURRENT',
      triggerTime: '2026-09-29T10:00:00.000Z',
      peakValues: { current: 12.5, vibration: 0.4 },
      reference: { current: 3.5, vibration: 0.12 },
      timeline: [
        { time: '2026-09-29T10:00:00.000Z', type: 'CURRENT', data: { rms: 4, timestamp: 1_790_000_002 } },
        { time: '2026-09-29T10:00:00.000Z', type: 'CURRENT', data: { rms: 12.5, timestamp: 1_790_000_001 } },
        { time: '2026-09-29T10:00:00.000Z', type: 'TOWER', data: { color: 'red' } },
      ],
    });
    expect(snapshot?.peakCurrent).toBe(12.5);
    expect(snapshot?.series).toHaveLength(1);
    expect(snapshot?.series[0]?.points.map((point) => point.value)).toEqual([12.5, 4]);
  });

  it('tolere un JSON absent ou malforme', () => {
    expect(toSensorSnapshot(null)).toBeNull();
    expect(toSensorSnapshot('x')).toBeNull();
    expect(toSensorSnapshot({ timeline: 'nope' })?.series).toEqual([]);
  });
});

describe('toResolveBody', () => {
  it('n envoie sur une vraie panne que les champs de sa branche', () => {
    expect(
      toResolveBody(
        { decision: 'TRUE_FAULT', actionTaken: 'Repair', faultType: 'OverCurrent', component: null, rootCause: 'Wear', comment: '  ' },
        [],
        null,
      ),
    ).toEqual({ decision: 'TRUE_FAULT', actionTaken: 'Repair', faultType: 'OverCurrent', rootCause: 'Wear' });
  });

  it('n envoie sur une fausse alerte que la raison, plus les pieces jointes', () => {
    expect(
      toResolveBody({ decision: 'FALSE_ALARM', falseAlarmReason: 'SensorIssue', comment: 'capteur debranche' }, ['u1'], 'a1'),
    ).toEqual({
      decision: 'FALSE_ALARM',
      falseAlarmReason: 'SensorIssue',
      comment: 'capteur debranche',
      photos: ['u1'],
      audioUrl: 'a1',
    });
  });
});

describe('orderDurations', () => {
  it('ne deduit attente et reparation que d une prise en charge datee', () => {
    const base = { createdAt: '2026-09-29T10:00:00Z', resolvedAt: '2026-09-29T10:30:00Z' };
    expect(orderDurations({ ...base, acceptedAt: null })).toEqual({ waitSeconds: null, repairSeconds: null, totalSeconds: 1800 });
    expect(orderDurations({ ...base, acceptedAt: '2026-09-29T10:10:00Z' })).toEqual({
      waitSeconds: 600,
      repairSeconds: 1200,
      totalSeconds: 1800,
    });
  });
});

const entry = (id: string, machineType: string | null, brand: string | null): KnowledgeSuggestion => ({
  id,
  errorCode: 'E1',
  machineType,
  brand,
  title: id,
  symptoms: [],
  causes: [],
  solutions: [],
  partsNeeded: [],
  avgRepairMinutes: null,
  occurrences: 1,
  validatedBy: null,
});

describe('pickKnowledgeSuggestion', () => {
  it('prefere type ET marque, puis type, puis generique', () => {
    const entries = [entry('generic', null, null), entry('type', 'sertisseuse', null), entry('both', 'Sertisseuse', 'KOMAX')];
    expect(pickKnowledgeSuggestion(entries, 'sertisseuse', 'komax')?.id).toBe('both');
    expect(pickKnowledgeSuggestion(entries.slice(0, 2), 'sertisseuse', 'komax')?.id).toBe('type');
    expect(pickKnowledgeSuggestion(entries.slice(0, 1), 'presse', null)?.id).toBe('generic');
  });

  it('ne propose jamais la fiche d un autre type de machine', () => {
    expect(pickKnowledgeSuggestion([entry('other', 'presse', null)], 'sertisseuse', null)).toBeNull();
  });
});

describe('previousFixesFor', () => {
  it('garde le meme code d erreur, hors l ordre courant', () => {
    const fix = (id: string, errorCode: string | null) => ({ id, errorCode }) as PreviousFix;
    const history = [fix('o1', 'E1'), fix('o2', 'E1'), fix('o3', 'E2')];
    expect(previousFixesFor(history, 'o1', 'E1').map((f) => f.id)).toEqual(['o2']);
    expect(previousFixesFor(history, 'o1', null)).toEqual([]);
  });
});
