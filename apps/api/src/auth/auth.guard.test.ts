import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AuthGuard } from './auth.guard';
import type { AuthService } from './auth.service';
import type { Principal } from './auth.types';
import { RequirePermissions } from './permissions.decorator';
import { Public } from './public.decorator';

const coach: Principal = {
  subject: 'u1',
  username: 'coach',
  roles: ['coach'],
  permissions: ['player:read'],
  academyId: 'acad-1',
  isAdmin: false,
};

const admin: Principal = {
  ...coach,
  roles: ['admin'],
  isAdmin: true,
  academyId: undefined,
};

class Handlers {
  @Public()
  open(): void {}

  @RequirePermissions('player:write')
  write(): void {}

  read(): void {}
}

const handlers = new Handlers();

interface FakeRequest {
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
  user?: Principal;
}

function context(handler: () => void, request: FakeRequest = {}): ExecutionContext {
  const req = { headers: {}, ...request };
  return {
    getHandler: () => handler,
    getClass: () => Handlers,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function fakeAuth(enabled: boolean, principal?: Principal): AuthService {
  return {
    enabled,
    verifyToken: async () => {
      if (!principal) throw new UnauthorizedException('no');
      return principal;
    },
  } as unknown as AuthService;
}

describe('AuthGuard', () => {
  it('allows public routes without a token', async () => {
    const guard = new AuthGuard(fakeAuth(true, coach), new Reflector());
    await expect(guard.canActivate(context(handlers.open))).resolves.toBe(true);
  });

  it('requires a bearer token when auth is enabled', async () => {
    const guard = new AuthGuard(fakeAuth(true, coach), new Reflector());
    await expect(guard.canActivate(context(handlers.read))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('attaches the principal to the request', async () => {
    const guard = new AuthGuard(fakeAuth(true, coach), new Reflector());
    const ctx = context(handlers.read, { headers: { authorization: 'Bearer t' } });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.switchToHttp().getRequest().user).toBe(coach);
  });

  it('rejects when a required permission is missing', async () => {
    const guard = new AuthGuard(fakeAuth(true, coach), new Reflector());
    await expect(
      guard.canActivate(
        context(handlers.write, { headers: { authorization: 'Bearer t' } }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets admin bypass permissions and academy scope', async () => {
    const guard = new AuthGuard(fakeAuth(true, admin), new Reflector());
    await expect(
      guard.canActivate(
        context(handlers.write, {
          headers: { authorization: 'Bearer t' },
          query: { academyId: 'another-academy' },
        }),
      ),
    ).resolves.toBe(true);
  });

  it('rejects access to another academy', async () => {
    const guard = new AuthGuard(fakeAuth(true, coach), new Reflector());
    await expect(
      guard.canActivate(
        context(handlers.read, {
          headers: { authorization: 'Bearer t' },
          query: { academyId: 'acad-2' },
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a token without academy_id when an academy is requested', async () => {
    const guard = new AuthGuard(
      fakeAuth(true, { ...coach, academyId: undefined }),
      new Reflector(),
    );
    await expect(
      guard.canActivate(
        context(handlers.read, {
          headers: { authorization: 'Bearer t' },
          query: { academyId: 'acad-1' },
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('uses a dev admin principal when auth is disabled', async () => {
    const guard = new AuthGuard(fakeAuth(false), new Reflector());
    const ctx = context(handlers.write);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.switchToHttp().getRequest().user.isAdmin).toBe(true);
  });
});
