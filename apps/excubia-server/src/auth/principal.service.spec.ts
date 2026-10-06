import { CacheService } from '../cache/cache.service';
import { PrincipalService } from './principal.service';

/**
 * Le cache du principal ne doit jamais retarder un changement de droits fait
 * via l'API : c'est la propriete que `JwtAuthGuard` garantissait en relisant
 * la base a chaque requete.
 */
describe('PrincipalService', () => {
  const ROLE = { id: 'r1', name: 'Chef', permissions: ['machine:read'] };
  const USER = {
    id: 'u1',
    role: 'CLIENT_ADMIN',
    companyId: 'c1',
    isActive: true,
    roleId: 'r1',
    roleRef: ROLE,
  };

  let findUnique: jest.Mock;
  let principals: PrincipalService;

  beforeEach(() => {
    findUnique = jest
      .fn()
      .mockImplementation(() => Promise.resolve(structuredClone(USER)));
    const prisma = { user: { findUnique } } as never;
    const config = { get: () => ({ principalCacheTtlSec: 60 }) } as never;
    principals = new PrincipalService(prisma, new CacheService(null), config);
  });

  it('compose le principal attendu par les guards', async () => {
    expect(await principals.load('u1')).toEqual({
      id: 'u1',
      role: 'CLIENT_ADMIN',
      companyId: 'c1',
      isActive: true,
      roleId: 'r1',
      roleName: 'Chef',
      permissions: ['machine:read'],
    });
  });

  it('un second appel ne touche pas la base', async () => {
    await principals.load('u1');
    await principals.load('u1');
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('invalidateUser force la relecture : une desactivation vaut aussitot', async () => {
    await principals.load('u1');
    findUnique.mockResolvedValueOnce({ ...USER, isActive: false });
    await principals.invalidateUser('u1');
    expect((await principals.load('u1'))!.isActive).toBe(false);
  });

  it('invalidateRole force la relecture des permissions de TOUS ses porteurs', async () => {
    await principals.load('u1');
    findUnique.mockResolvedValueOnce({
      ...USER,
      roleRef: { ...ROLE, permissions: [] },
    });
    await principals.invalidateRole('r1');
    expect((await principals.load('u1'))!.permissions).toEqual([]);
  });

  it('sans role attribue : aucune permission', async () => {
    findUnique.mockResolvedValue({ ...USER, roleId: null, roleRef: null });
    const p = await principals.load('u1');
    expect(p!.permissions).toEqual([]);
    expect(p!.roleName).toBeNull();
  });

  it('un compte inconnu rend null et n est pas mis en cache', async () => {
    findUnique.mockResolvedValueOnce(null);
    expect(await principals.load('u1')).toBeNull();
    // Recree juste apres : il doit etre vu, pas masque par un « absent » en cache.
    expect(await principals.load('u1')).not.toBeNull();
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('TTL a 0 : le cache est desactive, chaque appel relit la base', async () => {
    const config = { get: () => ({ principalCacheTtlSec: 0 }) } as never;
    const uncached = new PrincipalService(
      { user: { findUnique } } as never,
      new CacheService(null),
      config,
    );
    await uncached.load('u1');
    await uncached.load('u1');
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  describe('societe', () => {
    let company: jest.Mock;
    let svc: PrincipalService;

    beforeEach(() => {
      company = jest.fn().mockResolvedValue({ isActive: true });
      const prisma = {
        user: { findUnique },
        company: { findUnique: company },
      } as never;
      const config = { get: () => ({ principalCacheTtlSec: 60 }) } as never;
      svc = new PrincipalService(prisma, new CacheService(null), config);
    });

    it('active : lue une fois, puis depuis le cache', async () => {
      expect(await svc.isCompanyActive('c1')).toBe(true);
      expect(await svc.isCompanyActive('c1')).toBe(true);
      expect(company).toHaveBeenCalledTimes(1);
    });

    it('invalidateCompany : une desactivation vaut a la requete suivante', async () => {
      await svc.isCompanyActive('c1');
      company.mockResolvedValueOnce({ isActive: false });
      await svc.invalidateCompany('c1');
      expect(await svc.isCompanyActive('c1')).toBe(false);
    });

    it('societe inexistante : inactive, et pas mise en cache', async () => {
      company.mockResolvedValueOnce(null);
      expect(await svc.isCompanyActive('disparue')).toBe(false);
      expect(await svc.isCompanyActive('disparue')).toBe(true);
    });
  });
});
