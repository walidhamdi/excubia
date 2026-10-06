import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject, of } from 'rxjs';
import { selectAuthUser, selectPermissions } from '@core/state/auth/auth.selectors';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { AnalyticsApi } from '@domain/analytics/analytics.api';
import { UNTAKEN_TICKET_STATUSES } from '@shared/labels';
import { RealtimeService } from './realtime.service';
import { RepairOrderInbox } from './repair-order-inbox.service';

describe('RepairOrderInbox', () => {
  const api = { openRepairOrderCount: vi.fn() };
  let updates: Subject<unknown>;

  const setup = (permissions: string[]) => {
    updates = new Subject();
    TestBed.configureTestingModule({
      providers: [
        { provide: AnalyticsApi, useValue: api },
        {
          provide: RealtimeService,
          useValue: { on: (name: string) => (name === 'repair-order:update' ? updates : new Subject()) },
        },
        provideMockStore({
          selectors: [
            { selector: selectPermissions, value: permissions },
            { selector: selectAuthUser, value: { id: 'u1' } },
            { selector: selectActiveCompanyId, value: null },
          ],
        }),
      ],
    });
    const inbox = TestBed.inject(RepairOrderInbox);
    TestBed.tick();
    return inbox;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    api.openRepairOrderCount.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('compte les ordres non pris en charge (OPEN + REOPENED)', () => {
    api.openRepairOrderCount.mockReturnValue(of(3));
    const inbox = setup(['ticket:read']);
    vi.advanceTimersByTime(500);
    expect(api.openRepairOrderCount).toHaveBeenCalledWith(UNTAKEN_TICKET_STATUSES);
    expect(inbox.pending()).toBe(3);
  });

  it('se relit quand un ordre change d’etat', () => {
    api.openRepairOrderCount.mockReturnValue(of(3));
    const inbox = setup(['ticket:read']);
    vi.advanceTimersByTime(500);

    api.openRepairOrderCount.mockReturnValue(of(2));
    updates.next({ id: 'ro-1', status: 'IN_PROGRESS' });
    vi.advanceTimersByTime(500);
    expect(inbox.pending()).toBe(2);
  });

  it('reste a 0 sans ticket:read', () => {
    const inbox = setup([]);
    vi.advanceTimersByTime(500);
    expect(api.openRepairOrderCount).not.toHaveBeenCalled();
    expect(inbox.pending()).toBe(0);
  });
});
