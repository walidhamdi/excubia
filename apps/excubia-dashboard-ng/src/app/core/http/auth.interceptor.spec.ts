import { describe, expect, it } from 'vitest';
import { isApiUrl } from './auth.interceptor';

describe('isApiUrl', () => {
  it('reconnait l API derriere une origine relative (production, proxy de dev)', () => {
    expect(isApiUrl('/api/machines', '/api')).toBe(true);
    expect(isApiUrl('/api?x=1', '/api')).toBe(true);
  });

  it('reconnait l API en origine absolue', () => {
    expect(isApiUrl('http://localhost:3001/machines', 'http://localhost:3001')).toBe(true);
  });

  it('refuse tout le reste : le jeton ne doit pas fuiter vers un boitier ou un tiers', () => {
    expect(isApiUrl('http://192.168.1.30:8080/api/cameras', '/api')).toBe(false);
    expect(isApiUrl('/apiary/x', '/api')).toBe(false);
    expect(isApiUrl('http://localhost:30011/machines', 'http://localhost:3001')).toBe(false);
  });
});
