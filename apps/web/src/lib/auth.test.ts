import { afterEach, describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildAuthorizeUrl,
  buildLogoutUrl,
  clearPendingAuth,
  clearTokens,
  createCodeChallenge,
  decodeJwtPayload,
  exchangeCode,
  getAuthConfig,
  isTokenExpired,
  isValidCodeVerifier,
  loadPendingAuth,
  loadTokens,
  parseTokenResponse,
  randomString,
  savePendingAuth,
  saveTokens,
  type StorageLike,
  type TokenSet,
} from './auth';

function fakeStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const ORIGIN = 'http://localhost:3001';

afterEach(() => {
  delete process.env.NEXT_PUBLIC_KEYCLOAK_URL;
  delete process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID;
});

describe('PKCE', () => {
  it('matches the RFC 7636 test vector', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    await expect(createCodeChallenge(verifier)).resolves.toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('generates valid verifiers', () => {
    const verifier = randomString();
    expect(isValidCodeVerifier(verifier)).toBe(true);
    expect(randomString()).not.toBe(verifier);
    expect(isValidCodeVerifier('short')).toBe(false);
    expect(isValidCodeVerifier('x'.repeat(43) + '!')).toBe(false);
  });

  it('round-trips base64url', () => {
    const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = base64UrlEncode(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect([...base64UrlDecode(encoded)]).toEqual([...bytes]);
  });
});

describe('auth config and urls', () => {
  it('is null without NEXT_PUBLIC_KEYCLOAK_URL', () => {
    expect(getAuthConfig(ORIGIN)).toBeNull();
  });

  it('builds the authorize url', () => {
    process.env.NEXT_PUBLIC_KEYCLOAK_URL =
      'http://localhost:8080/realms/football-academy/';
    const config = getAuthConfig(ORIGIN)!;
    expect(config.issuer).toBe('http://localhost:8080/realms/football-academy');
    expect(config.clientId).toBe('faa-web');
    expect(config.redirectUri).toBe(`${ORIGIN}/auth/callback`);

    const url = new URL(
      buildAuthorizeUrl(config, { state: 'st', codeChallenge: 'ch' }),
    );
    expect(url.pathname).toBe(
      '/realms/football-academy/protocol/openid-connect/auth',
    );
    expect(url.searchParams.get('client_id')).toBe('faa-web');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback`);
    expect(url.searchParams.get('code_challenge')).toBe('ch');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('st');
  });

  it('builds the logout url with id_token_hint', () => {
    process.env.NEXT_PUBLIC_KEYCLOAK_URL =
      'http://localhost:8080/realms/football-academy';
    const config = getAuthConfig(ORIGIN)!;
    const url = new URL(buildLogoutUrl(config, 'id-token'));
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${ORIGIN}/`);
    expect(url.searchParams.get('id_token_hint')).toBe('id-token');
  });
});

describe('token handling', () => {
  const tokens: TokenSet = {
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: 1_000_000,
  };

  it('round-trips tokens through storage', () => {
    const storage = fakeStorage();
    saveTokens(storage, tokens);
    expect(loadTokens(storage)).toEqual(tokens);
    clearTokens(storage);
    expect(loadTokens(storage)).toBeNull();
  });

  it('ignores corrupted storage', () => {
    const storage = fakeStorage();
    storage.setItem('faa.auth.tokens', '{not json');
    expect(loadTokens(storage)).toBeNull();
    storage.setItem('faa.auth.tokens', JSON.stringify({ accessToken: 'a' }));
    expect(loadTokens(storage)).toBeNull();
  });

  it('detects expiry with a safety skew', () => {
    expect(isTokenExpired(tokens, 900_000)).toBe(false);
    expect(isTokenExpired(tokens, 990_000)).toBe(true);
    expect(isTokenExpired(tokens, 1_100_000)).toBe(true);
  });

  it('round-trips pending auth state', () => {
    const storage = fakeStorage();
    savePendingAuth(storage, { state: 's', verifier: 'v' });
    expect(loadPendingAuth(storage)).toEqual({ state: 's', verifier: 'v' });
    clearPendingAuth(storage);
    expect(loadPendingAuth(storage)).toBeNull();
  });

  it('parses token responses', () => {
    const parsed = parseTokenResponse(
      { access_token: 'a', expires_in: 60, refresh_token: 'r' },
      5000,
    );
    expect(parsed).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      idToken: undefined,
      expiresAt: 65_000,
    });
    expect(() => parseTokenResponse({ error: 'invalid_grant' })).toThrow(
      /invalid_grant/,
    );
  });

  it('exchanges a code with the token endpoint', async () => {
    process.env.NEXT_PUBLIC_KEYCLOAK_URL =
      'http://localhost:8080/realms/football-academy';
    const config = getAuthConfig(ORIGIN)!;
    let seenBody = '';
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(
        'http://localhost:8080/realms/football-academy/protocol/openid-connect/token',
      );
      seenBody = String(init?.body);
      return new Response(
        JSON.stringify({ access_token: 'new-token', expires_in: 120 }),
        { status: 200 },
      );
    }) as typeof fetch;

    const tokens = await exchangeCode(config, 'code-1', 'verifier-1', fakeFetch);

    expect(tokens.accessToken).toBe('new-token');
    const body = new URLSearchParams(seenBody);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-1');
    expect(body.get('code_verifier')).toBe('verifier-1');
    expect(body.get('client_id')).toBe('faa-web');
  });

  it('decodes a jwt payload for display only', () => {
    const payload = base64UrlEncode(
      new TextEncoder().encode(JSON.stringify({ preferred_username: 'coach1' })),
    );
    const token = `header.${payload}.signature`;
    expect(decodeJwtPayload(token)).toEqual({ preferred_username: 'coach1' });
    expect(decodeJwtPayload('not-a-jwt')).toBeNull();
  });
});
