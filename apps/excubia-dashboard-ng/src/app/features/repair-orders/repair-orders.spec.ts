import { describe, expect, it } from 'vitest';
import { toRepairOrder } from '@domain/repair-orders/repair-order.mapper';
import type { RepairOrderDto } from '@domain/repair-orders/repair-order.dto';
import { matchesFilters, parseListQuery, sameFilters, toListParams } from './repair-orders-query';
import { availableActions, buildTimeline, orderSummaryText } from './repair-order-view';

const order = (patch: Partial<RepairOrderDto> = {}) =>
  toRepairOrder({
    id: 'o1',
    machineId: 'm1',
    status: 'OPEN',
    priority: 'HIGH',
    createdAt: '2026-09-29T10:00:00Z',
    description: 'Surintensité moteur',
    errorCode: 'E42',
    machine: { id: 'm1', name: 'SERTISSEUSE-03', zone: 'Atelier B' },
    ...patch,
  });

describe('parseListQuery / toListParams', () => {
  it('ignore les valeurs inconnues venues de la barre d adresse', () => {
    expect(parseListQuery({ status: 'DROP TABLE', priority: 'URGENT', page: '-3', size: '100000', view: 'x' })).toEqual({
      view: 'grouped',
      status: null,
      priority: null,
      search: '',
      page: 0,
      pageSize: 25,
    });
  });

  it('fait l aller-retour URL sans y ecrire les valeurs par defaut', () => {
    const query = parseListQuery({ status: 'OPEN', q: 'moteur', page: '2', size: '50', view: 'flat' });
    expect(parseListQuery(toListParams(query) as Record<string, string>)).toEqual(query);
    expect(toListParams(parseListQuery({}))).toEqual({ view: null, status: null, priority: null, q: null, page: null, size: null });
  });

  it('distingue un changement de filtres d un changement de page', () => {
    const base = parseListQuery({ status: 'OPEN' });
    expect(sameFilters(base, { ...base, page: 3 })).toBe(true);
    expect(sameFilters(base, { ...base, search: 'x' })).toBe(false);
  });
});

describe('matchesFilters', () => {
  it('applique statut, priorite et recherche comme le serveur', () => {
    const query = { status: null, priority: null, search: '' };
    expect(matchesFilters(order(), { ...query, search: 'atelier b' })).toBe(true);
    expect(matchesFilters(order(), { ...query, search: 'e42' })).toBe(true);
    expect(matchesFilters(order(), { ...query, search: 'vibration' })).toBe(false);
    expect(matchesFilters(order(), { ...query, status: 'CLOSED' })).toBe(false);
    expect(matchesFilters(order(), { ...query, priority: 'HIGH' })).toBe(true);
  });
});

describe('availableActions', () => {
  const all = { update: true, assign: true, close: true, readUsers: true };

  it('propose de prendre en charge un ordre ouvert que personne n a pris', () => {
    expect(availableActions(order(), all)).toEqual({ accept: true, start: false, resolve: false, close: false, assign: true });
  });

  it('ne propose pas d accepter un ordre deja pris par un autre', () => {
    expect(availableActions(order({ status: 'ASSIGNED', acceptedByUserId: 'u2' }), all).accept).toBe(false);
  });

  it('suit le cycle : en cours -> cloturer, resolu -> fermer', () => {
    expect(availableActions(order({ status: 'IN_PROGRESS' }), all).resolve).toBe(true);
    expect(availableActions(order({ status: 'RESOLVED' }), all)).toEqual({
      accept: false,
      start: false,
      resolve: false,
      close: true,
      assign: false,
    });
  });

  it('masque tout sans permission', () => {
    const none = { update: false, assign: false, close: false, readUsers: false };
    expect(Object.values(availableActions(order({ status: 'IN_PROGRESS' }), none)).some(Boolean)).toBe(false);
  });
});

describe('buildTimeline', () => {
  it('ordonne creation, escalade, prise en charge et resolution dans le temps', () => {
    const timeline = buildTimeline(
      order({
        status: 'RESOLVED',
        acceptedAt: '2026-09-29T10:12:00Z',
        acceptedByUserId: 'u1',
        assignedTo: { id: 'u1', name: 'Ali' },
        resolvedAt: '2026-09-29T10:40:00Z',
      }),
      [
        {
          id: 'n1',
          levelNumber: 1,
          levelName: 'Techniciens',
          kind: 'ALERT',
          attempt: 1,
          channel: 'push',
          recipientName: 'Ali',
          sentAt: '2026-09-29T10:05:00Z',
          respondedAt: null,
        },
      ],
    );
    expect(timeline.map((entry) => entry.key)).toEqual(['created', 'esc-n1', 'accepted', 'resolved']);
    expect(timeline[2]?.label).toBe('Pris en charge par Ali');
    expect(timeline[2]?.detail).toBe('Attente : 12 min');
    expect(timeline[1]?.detail).toBe('PUSH → Ali');
  });
});

describe('orderSummaryText', () => {
  it('resume l ordre en francais, lisible hors de l application', () => {
    const text = orderSummaryText(order());
    expect(text).toContain('#E42');
    expect(text).toContain('SERTISSEUSE-03 (Atelier B)');
    expect(text).toContain('Statut : Ouvert · Priorité : Haute');
    expect(text).toContain('Technicien : non assigné');
  });
});
