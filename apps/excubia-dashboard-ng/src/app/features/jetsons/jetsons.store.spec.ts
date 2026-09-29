import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { selectPermissions } from '@core/state/auth/auth.selectors';
import { selectActiveCompanyId } from '@core/state/tenant/tenant.selectors';
import { NotificationService } from '@core/errors/notification.service';
import { JetsonsApi } from '@domain/jetsons/jetsons.api';
import type { DetectedJetson, Jetson } from '@domain/jetsons/jetsons.model';
import { JetsonsStore } from './jetsons.store';

const jetson = (overrides: Partial<Jetson>): Jetson => ({
  id: 'j',
  matricule: 'm',
  label: null,
  displayName: 'm',
  status: 'AVAILABLE',
  online: false,
  lastSignalAt: null,
  lastKnownIp: null,
  source: 'manual',
  companyId: 'c1',
  companyName: null,
  machine: null,
  health: null,
  ...overrides,
});

const detected: DetectedJetson = {
  matricule: 'new-1',
  label: null,
  ip: '10.0.0.9',
  source: 'announce',
  sensors: [],
  lastSeenAt: '2026-09-29T10:00:00Z',
  online: true,
};

describe('JetsonsStore', () => {
  const api = {
    list: vi.fn(),
    detected: vi.fn(),
    adopt: vi.fn(),
    dismissDetected: vi.fn(),
  };

  const setup = (permissions: string[]) => {
    TestBed.configureTestingModule({
      providers: [
        JetsonsStore,
        { provide: JetsonsApi, useValue: api },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
        provideMockStore({
          selectors: [
            { selector: selectPermissions, value: permissions },
            { selector: selectActiveCompanyId, value: null },
          ],
        }),
      ],
    });
    const store = TestBed.inject(JetsonsStore);
    TestBed.tick();
    return store;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    TestBed.resetTestingModule();
    api.list.mockReturnValue(
      of([
        jetson({ id: 'a', label: 'Presse', status: 'BOUND', online: true, machine: { id: 'm1', name: 'Sertisseuse', zone: null } }),
        jetson({ id: 'b', matricule: 'zz-99', status: 'UNALLOCATED', companyId: null }),
      ]),
    );
    api.detected.mockReturnValue(of([detected]));
  });

  it('calcule les compteurs et cherche aussi dans la machine et le libelle de statut', () => {
    const store = setup(['jetson:read']);
    expect(store.stats()).toEqual({ total: 2, online: 1, bound: 1, unallocated: 1 });

    store.setSearch('sertis');
    expect(store.filtered().map((j) => j.id)).toEqual(['a']);
    store.setSearch('non alloué');
    expect(store.filtered().map((j) => j.id)).toEqual(['b']);
  });

  it("ne lit les detectes qu'avec la permission", () => {
    setup(['jetson:read']);
    expect(api.detected).not.toHaveBeenCalled();
  });

  it("retire le detecte adopte et relit la flotte", async () => {
    const store = setup(['jetson:read', 'jetson:read-detected', 'jetson:adopt']);
    expect(store.detected()).toHaveLength(1);
    api.adopt.mockReturnValue(of(jetson({ id: 'c', matricule: 'new-1' })));

    expect(await store.adopt({ matricule: 'new-1', label: null, companyId: null })).toBe(true);
    expect(store.detected()).toEqual([]);
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});
