/**
 * مصادقة الويب عبر Keycloak: OIDC Authorization Code + PKCE لتطبيق SPA
 * (بلا سر عميل). بدون `NEXT_PUBLIC_KEYCLOAK_URL` يعمل التطبيق في وضع التطوير
 * بلا توكن، ويقبل API الطلبات إن لم يكن `KEYCLOAK_ISSUER` مضبوطًا عنده.
 */

export interface AuthConfig {
  /** عنوان الريلم: http://localhost:8080/realms/football-academy */
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  postLogoutRedirectUri: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  /** انتهاء الصلاحية (epoch ms). */
  expiresAt: number;
}

export interface PendingAuth {
  state: string;
  verifier: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

const TOKENS_KEY = 'faa.auth.tokens';
const PENDING_KEY = 'faa.auth.pending';

const UNRESERVED =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

/** إعدادات المصادقة من متغيرات البيئة العامة (أو null في وضع التطوير). */
export function getAuthConfig(origin: string): AuthConfig | null {
  const issuer = process.env.NEXT_PUBLIC_KEYCLOAK_URL;
  if (!issuer) return null;
  const base = issuer.replace(/\/+$/, '');
  return {
    issuer: base,
    clientId: process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID ?? 'faa-web',
    redirectUri: `${origin}/auth/callback`,
    scope: 'openid profile email',
    postLogoutRedirectUri: `${origin}/`,
  };
}

// -- PKCE والأمان ---------------------------------------------------------

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** سلسلة عشوائية آمنة (base64url) للـ state وcode_verifier. */
export function randomString(byteLength = 48): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** code_challenge = base64url(SHA-256(verifier)) حسب RFC 7636. */
export async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return base64UrlEncode(new Uint8Array(digest));
}

export function isValidCodeVerifier(verifier: string): boolean {
  return (
    verifier.length >= 43 &&
    verifier.length <= 128 &&
    [...verifier].every((char) => UNRESERVED.includes(char))
  );
}

// -- الروابط --------------------------------------------------------------

export function buildAuthorizeUrl(
  config: AuthConfig,
  params: { state: string; codeChallenge: string },
): string {
  const url = new URL(`${config.issuer}/protocol/openid-connect/auth`);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', config.scope);
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export function tokenEndpoint(config: AuthConfig): string {
  return `${config.issuer}/protocol/openid-connect/token`;
}

export function buildLogoutUrl(config: AuthConfig, idToken?: string): string {
  const url = new URL(`${config.issuer}/protocol/openid-connect/logout`);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('post_logout_redirect_uri', config.postLogoutRedirectUri);
  if (idToken) url.searchParams.set('id_token_hint', idToken);
  return url.toString();
}

// -- تبادل الكود ----------------------------------------------------------

export function parseTokenResponse(
  response: TokenResponse,
  now = Date.now(),
): TokenSet {
  if (!response.access_token) {
    throw new Error(
      response.error_description ?? response.error ?? 'استجابة توكن غير صالحة',
    );
  }
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    idToken: response.id_token,
    expiresAt: now + (response.expires_in ?? 300) * 1000,
  };
}

export async function exchangeCode(
  config: AuthConfig,
  code: string,
  verifier: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.clientId,
    code,
    redirect_uri: config.redirectUri,
    code_verifier: verifier,
  });
  const response = await fetchImpl(tokenEndpoint(config), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const payload = (await response.json()) as TokenResponse;
  if (!response.ok) {
    throw new Error(
      payload.error_description ?? payload.error ?? `فشل تبادل الكود (${response.status})`,
    );
  }
  return parseTokenResponse(payload);
}

// -- التخزين --------------------------------------------------------------

export function saveTokens(storage: StorageLike, tokens: TokenSet): void {
  storage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

export function loadTokens(storage: StorageLike): TokenSet | null {
  const raw = storage.getItem(TOKENS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TokenSet;
    if (typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearTokens(storage: StorageLike): void {
  storage.removeItem(TOKENS_KEY);
}

export function isTokenExpired(
  tokens: TokenSet,
  now = Date.now(),
  skewMs = 30_000,
): boolean {
  return tokens.expiresAt - skewMs <= now;
}

export function savePendingAuth(storage: StorageLike, pending: PendingAuth): void {
  storage.setItem(PENDING_KEY, JSON.stringify(pending));
}

export function loadPendingAuth(storage: StorageLike): PendingAuth | null {
  const raw = storage.getItem(PENDING_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingAuth;
    return typeof parsed.state === 'string' && typeof parsed.verifier === 'string'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export function clearPendingAuth(storage: StorageLike): void {
  storage.removeItem(PENDING_KEY);
}

/** فك حمولة JWT للعرض فقط (لا يُستخدم للتحقق الأمني — الـ API يتحقق). */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1]))) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}
