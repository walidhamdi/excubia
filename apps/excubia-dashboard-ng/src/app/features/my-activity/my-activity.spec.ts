import { describe, expect, it } from 'vitest';
import { toRepairOrder } from '@domain/repair-orders/repair-order.mapper';
import type { RepairOrderDto } from '@domain/repair-orders/repair-order.dto';
import { myActivity } from './my-activity';

const order = (id: string, patch: Partial<RepairOrderDto>) =>
  toRepairOrder({ id, machineId: 'm1', status: 'OPEN', priority: 'LOW', createdAt: '2026-09-29T10:00:00Z', ...patch });

describe('myActivity', () => {
  const orders = [
    order('assigned', { status: 'IN_PROGRESS', assignedTo: { id: 'me', name: 'Moi' } }),
    order('relieved', { status: 'RESOLVED', resolvedByUserId: 'me', resolvedAt: '2026-09-29T10:20:00Z' }),
    order('accepted', { status: 'CLOSED', acceptedByUserId: 'me', resolvedAt: '2026-09-29T10:40:00Z' }),
    order('reopened', { status: 'REOPENED', assignedTo: { id: 'me', name: 'Moi' } }),
    order('other', { status: 'IN_PROGRESS', assignedTo: { id: 'someone', name: 'Autre' } }),
  ];

  it('retient ce que j ai affecte, pris ou resolu, et rien d autre', () => {
    const activity = myActivity(orders, 'me');
    expect(activity.mine.map((o) => o.id)).not.toContain('other');
    expect(activity.inProgress.map((o) => o.id)).toEqual(['assigned']);
    expect(activity.resolved.map((o) => o.id)).toEqual(['accepted', 'relieved']);
    expect(activity.reopened.map((o) => o.id)).toEqual(['reopened']);
  });

  it('moyenne creation -> resolution sur les seuls ordres resolus dates', () => {
    expect(myActivity(orders, 'me').averageResolutionSeconds).toBe(1800);
    expect(myActivity(orders, null).mine).toEqual([]);
  });
});
