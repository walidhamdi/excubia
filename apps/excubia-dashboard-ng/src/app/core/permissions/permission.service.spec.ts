import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { selectPermissions } from '@core/state/auth/auth.selectors';
import { PermissionService } from './permission.service';

describe('PermissionService', () => {
  let store: MockStore;
  let service: PermissionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideMockStore({ selectors: [{ selector: selectPermissions, value: ['machine:read'] }] })],
    });
    store = TestBed.inject(MockStore);
    service = TestBed.inject(PermissionService);
  });

  it('repond d apres les permissions accordees par le serveur, pas d apres le role', () => {
    expect(service.can('machine:read')()).toBe(true);
    expect(service.can('machine:delete')()).toBe(false);
  });

  it('hasAny : une seule permission detenue suffit', () => {
    expect(service.hasAny('company:read', 'machine:read')).toBe(true);
    expect(service.hasAny('company:read')).toBe(false);
  });

  it('suit les changements de permissions (nouveau /auth/me, autre compte)', () => {
    const canDelete = service.can('machine:delete');
    store.overrideSelector(selectPermissions, ['machine:read', 'machine:delete']);
    store.refreshState();
    expect(canDelete()).toBe(true);
  });

  it('reutilise le meme signal pour une meme cle', () => {
    expect(service.can('zone:read')).toBe(service.can('zone:read'));
  });
});
