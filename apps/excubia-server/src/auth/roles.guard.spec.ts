import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard';
import { IS_PUBLIC_KEY } from './public.decorator';
import { ROLES_KEY } from './roles.decorator';

/**
 * Builds an ExecutionContext whose metadata lookups answer from `meta`, so the
 * guard runs against a real Reflector rather than a stubbed one.
 */
const contextFor = (
  meta: { roles?: Role[]; isPublic?: boolean },
  user?: { role: Role },
  type: 'http' | 'ws' = 'http',
): ExecutionContext => {
  const handler = () => undefined;
  const cls = class Controller {};
  if (meta.roles) Reflect.defineMetadata(ROLES_KEY, meta.roles, handler);
  if (meta.isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
  return {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
};

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows a route with no @Roles() for any authenticated user', () => {
    expect(guard.canActivate(contextFor({}, { role: 'TECHNICIAN' }))).toBe(
      true,
    );
  });

  it('allows a listed role', () => {
    expect(
      guard.canActivate(
        contextFor({ roles: ['CLIENT_ADMIN'] }, { role: 'CLIENT_ADMIN' }),
      ),
    ).toBe(true);
  });

  it('rejects an unlisted role', () => {
    expect(() =>
      guard.canActivate(
        contextFor({ roles: ['CLIENT_ADMIN'] }, { role: 'TECHNICIAN' }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('does NOT give SUPER_ADMIN an implicit bypass', () => {
    // A blanket bypass would let the platform owner, whose companyId is null,
    // reach company-scoped writes and create orphan rows. It has to be listed.
    expect(() =>
      guard.canActivate(
        contextFor({ roles: ['CLIENT_ADMIN'] }, { role: 'SUPER_ADMIN' }),
      ),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(
        contextFor(
          { roles: ['CLIENT_ADMIN', 'SUPER_ADMIN'] },
          { role: 'SUPER_ADMIN' },
        ),
      ),
    ).toBe(true);
  });

  it('rejects a restricted route with no principal at all', () => {
    expect(() =>
      guard.canActivate(contextFor({ roles: ['CLIENT_ADMIN'] }, undefined)),
    ).toThrow(UnauthorizedException);
  });

  it('skips public routes', () => {
    expect(
      guard.canActivate(
        contextFor({ roles: ['CLIENT_ADMIN'], isPublic: true }, undefined),
      ),
    ).toBe(true);
  });

  it('skips non-HTTP contexts (the socket.io gateway)', () => {
    expect(
      guard.canActivate(
        contextFor({ roles: ['CLIENT_ADMIN'] }, undefined, 'ws'),
      ),
    ).toBe(true);
  });
});
