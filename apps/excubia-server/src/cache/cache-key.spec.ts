import { ForbiddenException } from '@nestjs/common';
import { bucketTime, cacheKey, readScopeKey } from './cache-key';
import type { AuthUser } from '../auth/auth-user';

const clientA = {
  id: 'u1',
  role: 'CLIENT_ADMIN',
  companyId: 'company-a',
} as AuthUser;
const clientB = {
  id: 'u2',
  role: 'CLIENT_ADMIN',
  companyId: 'company-b',
} as AuthUser;
const superAdmin = {
  id: 's',
  role: 'SUPER_ADMIN',
  companyId: null,
} as AuthUser;

describe('readScopeKey', () => {
  it('deux societes n ont jamais la meme portee', () => {
    expect(readScopeKey(clientA)).not.toBe(readScopeKey(clientB));
  });

  it('refuse (403) un companyId etranger, comme le chemin non cache', () => {
    expect(() => readScopeKey(clientA, 'company-b')).toThrow(
      ForbiddenException,
    );
  });

  it('distingue la vue plateforme de la selection d une societe', () => {
    expect(readScopeKey(superAdmin)).toBe('platform:*');
    expect(readScopeKey(superAdmin, 'company-a')).toBe('platform:company-a');
    expect(readScopeKey(superAdmin, 'company-a')).not.toBe(
      readScopeKey(clientA),
    );
  });
});

describe('bucketTime', () => {
  it('deux instants du meme intervalle donnent la meme valeur', () => {
    expect(bucketTime('2026-09-30T10:00:05.123Z', 60)).toBe(
      bucketTime('2026-09-30T10:00:59.999Z', 60),
    );
  });

  it('deux intervalles differents restent distincts', () => {
    expect(bucketTime('2026-09-30T10:00:59Z', 60)).not.toBe(
      bucketTime('2026-09-30T10:01:00Z', 60),
    );
  });

  it('laisse passer l absence et une valeur illisible telle quelle', () => {
    expect(bucketTime(undefined, 60)).toBeUndefined();
    expect(bucketTime('pas une date', 60)).toBe('pas une date');
  });
});

describe('cacheKey', () => {
  it('ignore l ordre des proprietes et les valeurs absentes', () => {
    expect(cacheKey('ns', 's', { a: 1, b: 2, c: undefined })).toBe(
      cacheKey('ns', 's', { b: 2, a: 1 }),
    );
  });

  it('change avec un parametre', () => {
    expect(cacheKey('ns', 's', { zone: 'A' })).not.toBe(
      cacheKey('ns', 's', { zone: 'B' }),
    );
  });

  it('porte la portee en clair', () => {
    expect(cacheKey('ns', 'company:x:TECHNICIAN')).toMatch(
      /^ns:company:x:TECHNICIAN:/,
    );
  });
});
