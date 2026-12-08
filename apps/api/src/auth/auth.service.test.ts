import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { sign, type SignOptions } from 'jsonwebtoken';
import { AuthService } from './auth.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
const jwks = { keys: [{ ...publicJwk, kid: 'test-key', alg: 'RS256', use: 'sig' }] };

const ISSUER = 'http://keycloak.test/realms/football-academy';

let server: Server;
let baseUrl = '';

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === '/jwks') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(jwks));
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

afterEach(() => {
  delete process.env.KEYCLOAK_ISSUER;
  delete process.env.KEYCLOAK_JWKS_URI;
  delete process.env.KEYCLOAK_CLIENT_IDS;
});

function configure(): void {
  process.env.KEYCLOAK_ISSUER = ISSUER;
  process.env.KEYCLOAK_JWKS_URI = `${baseUrl}/jwks`;
  process.env.KEYCLOAK_CLIENT_IDS = 'faa-web,faa-api';
}

interface TokenOptions {
  key?: typeof privateKey;
  kid?: string;
  issuer?: string;
  expiresIn?: SignOptions['expiresIn'] | null;
}

function makeToken(
  overrides: Record<string, unknown> = {},
  options: TokenOptions = {},
): string {
  const signOptions: SignOptions = {
    algorithm: 'RS256',
    keyid: options.kid ?? 'test-key',
    issuer: options.issuer ?? ISSUER,
  };
  if (options.expiresIn !== null) {
    signOptions.expiresIn = options.expiresIn ?? '5m';
  }
  return sign(
    {
      sub: 'user-1',
      preferred_username: 'coach1',
      email: 'coach@example.com',
      azp: 'faa-web',
      realm_access: { roles: ['coach'] },
      resource_access: { 'faa-api': { roles: ['player:read', 'report:generate'] } },
      academy_id: 'academy-1',
      ...overrides,
    },
    options.key ?? privateKey,
    signOptions,
  );
}

describe('AuthService (Keycloak JWT)', () => {
  it('is disabled without KEYCLOAK_ISSUER', () => {
    const service = new AuthService();
    expect(service.enabled).toBe(false);
  });

  it('verifies a valid token and extracts the principal', async () => {
    configure();
    const service = new AuthService();

    const principal = await service.verifyToken(makeToken());

    expect(principal).toMatchObject({
      subject: 'user-1',
      username: 'coach1',
      email: 'coach@example.com',
      academyId: 'academy-1',
      isAdmin: false,
    });
    expect(principal.roles).toEqual(
      expect.arrayContaining(['coach', 'player:read', 'report:generate']),
    );
    expect(principal.permissions).toEqual(
      expect.arrayContaining(['player:read', 'report:generate']),
    );
  });

  it('marks admin from realm roles', async () => {
    configure();
    const service = new AuthService();

    const principal = await service.verifyToken(
      makeToken({ realm_access: { roles: ['admin'] } }),
    );

    expect(principal.isAdmin).toBe(true);
  });

  it('rejects an expired token', async () => {
    configure();
    const service = new AuthService();
    const expired = makeToken(
      { exp: Math.floor(Date.now() / 1000) - 10 },
      { expiresIn: null },
    );

    await expect(service.verifyToken(expired)).rejects.toThrow();
  });

  it('rejects a token from another issuer', async () => {
    configure();
    const service = new AuthService();

    await expect(
      service.verifyToken(makeToken({}, { issuer: 'http://evil.test/realms/x' })),
    ).rejects.toThrow();
  });

  it('rejects a token signed with another key', async () => {
    configure();
    const service = new AuthService();
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

    await expect(
      service.verifyToken(makeToken({}, { key: other.privateKey })),
    ).rejects.toThrow();
  });

  it('rejects an unknown key id', async () => {
    configure();
    const service = new AuthService();

    await expect(
      service.verifyToken(makeToken({}, { kid: 'missing-key' })),
    ).rejects.toThrow(/مفتاح/);
  });

  it('rejects a disallowed client', async () => {
    configure();
    const service = new AuthService();

    await expect(
      service.verifyToken(makeToken({ azp: 'unknown-client' })),
    ).rejects.toThrow(/العميل غير مسموح/);
  });
});
