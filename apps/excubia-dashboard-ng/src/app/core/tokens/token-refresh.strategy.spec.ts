import { TestBed } from '@angular/core/testing';
import { Subject, firstValueFrom, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiService } from '@core/auth/auth-api.service';
import type { RefreshResponseDto } from '@core/auth/auth.dto';
import { RefreshTokenStrategy, TokenRefreshStrategy } from './token-refresh.strategy';
import { TokenStore } from './token-store';

class MemoryTokenStore extends TokenStore {
  access: string | null = 'expired-access';
  refreshToken: string | null = 'refresh-1';
  read = () => this.access;
  readRefresh = () => this.refreshToken;
  write(token: string, refreshToken?: string | null) {
    this.access = token;
    if (refreshToken) this.refreshToken = refreshToken;
  }
  clear() {
    this.access = null;
    this.refreshToken = null;
  }
}

describe('RefreshTokenStrategy', () => {
  let store: MemoryTokenStore;
  const api = { refresh: vi.fn() };

  beforeEach(() => {
    api.refresh.mockReset();
    store = new MemoryTokenStore();
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenStore, useValue: store },
        { provide: AuthApiService, useValue: api },
      ],
    });
  });

  it('est la strategie injectee par defaut (plus de NoRefresh qui deconnecte toutes les 15 min)', () => {
    expect(TestBed.inject(TokenRefreshStrategy)).toBeInstanceOf(RefreshTokenStrategy);
  });

  it('echange le refresh token, stocke la paire tournee et emet le nouvel access token', async () => {
    const reply = new Subject<RefreshResponseDto>();
    api.refresh.mockReturnValue(reply);
    const result = firstValueFrom(TestBed.inject(TokenRefreshStrategy).refresh());
    reply.next({ accessToken: 'access-2', refreshToken: 'refresh-2' });
    reply.complete();

    expect(await result).toBe('access-2');
    expect(api.refresh).toHaveBeenCalledWith('refresh-1');
    expect(store.access).toBe('access-2');
    expect(store.refreshToken).toBe('refresh-2');
  });

  it('vol unique : des 401 simultanes partagent UNE seule rotation', async () => {
    const reply = new Subject<RefreshResponseDto>();
    api.refresh.mockReturnValue(reply);
    const strategy = TestBed.inject(TokenRefreshStrategy);
    const a = firstValueFrom(strategy.refresh());
    const b = firstValueFrom(strategy.refresh());
    reply.next({ accessToken: 'access-2', refreshToken: 'refresh-2' });
    reply.complete();

    expect(await a).toBe('access-2');
    expect(await b).toBe('access-2');
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  it('emet null sans appeler le serveur quand aucun refresh token n’est stocke', async () => {
    store.refreshToken = null;
    expect(await firstValueFrom(TestBed.inject(TokenRefreshStrategy).refresh())).toBeNull();
    expect(api.refresh).not.toHaveBeenCalled();
  });

  it('emet null si le serveur refuse, puis permet une nouvelle tentative', async () => {
    api.refresh.mockReturnValue(throwError(() => ({ status: 401 })));
    const strategy = TestBed.inject(TokenRefreshStrategy);
    expect(await firstValueFrom(strategy.refresh())).toBeNull();
    expect(await firstValueFrom(strategy.refresh())).toBeNull();
    expect(api.refresh).toHaveBeenCalledTimes(2);
  });
});
