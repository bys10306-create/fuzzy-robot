import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import {
  decode,
  verify,
  type Jwt,
  type JwtPayload,
} from 'jsonwebtoken';
import { createPublicKey, type KeyObject } from 'node:crypto';
import type { Principal } from './auth.types';

interface JsonWebKey {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

interface JwksCache {
  fetchedAt: number;
  keys: Map<string, KeyObject>;
}

/**
 * التحقق من توكنات Keycloak (RS256 عبر JWKS) واستخراج الهوية والأدوار.
 *
 * الإعدادات من البيئة:
 *   KEYCLOAK_ISSUER     مثل http://localhost:8080/realms/football-academy
 *   KEYCLOAK_JWKS_URI   اختيارية (افتراضيًا issuer + /protocol/openid-connect/certs)
 *   KEYCLOAK_CLIENT_IDS العملاء المسموح إصدار التوكن لهم (افتراضيًا faa-web,faa-api,faa-mobile)
 *   KEYCLOAK_JWKS_TTL_MS مدة كاش المفاتيح (افتراضيًا 5 دقائق)
 *
 * بدون KEYCLOAK_ISSUER تكون المصادقة معطّلة (وضع التطوير فقط).
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly issuer: string | undefined;
  private readonly jwksUri: string | undefined;
  private readonly allowedClients: string[];
  private cache: JwksCache | null = null;

  constructor() {
    this.issuer = process.env.KEYCLOAK_ISSUER;
    this.jwksUri =
      process.env.KEYCLOAK_JWKS_URI ??
      (this.issuer ? `${this.issuer}/protocol/openid-connect/certs` : undefined);
    this.allowedClients = (
      process.env.KEYCLOAK_CLIENT_IDS ?? 'faa-web,faa-api,faa-mobile'
    )
      .split(',')
      .map((client) => client.trim())
      .filter(Boolean);
    if (!this.issuer) {
      this.logger.warn(
        'KEYCLOAK_ISSUER غير مضبوط — المصادقة معطّلة (وضع التطوير فقط).',
      );
    }
  }

  get enabled(): boolean {
    return Boolean(this.issuer);
  }

  async verifyToken(token: string): Promise<Principal> {
    if (!this.issuer || !this.jwksUri) {
      throw new UnauthorizedException('المصادقة غير مهيأة');
    }

    const decoded = decode(token, { complete: true }) as Jwt | null;
    if (!decoded || typeof decoded === 'string') {
      throw new UnauthorizedException('توكن غير صالح');
    }

    const key = await this.publicKey(decoded.header.kid);
    let payload: JwtPayload;
    try {
      payload = verify(token, key, {
        algorithms: ['RS256'],
        issuer: this.issuer,
      }) as JwtPayload;
    } catch (error) {
      throw new UnauthorizedException(`توكن مرفوض: ${(error as Error).message}`);
    }

    const azp = typeof payload.azp === 'string' ? payload.azp : undefined;
    if (azp && !this.allowedClients.includes(azp)) {
      throw new UnauthorizedException(`العميل غير مسموح: ${azp}`);
    }

    return toPrincipal(payload);
  }

  private async publicKey(kid?: string): Promise<KeyObject> {
    const keys = await this.jwksKeys();
    const key = kid ? keys.get(kid) : keys.values().next().value;
    if (!key) {
      throw new UnauthorizedException('مفتاح توقيع غير معروف');
    }
    return key;
  }

  private async jwksKeys(): Promise<Map<string, KeyObject>> {
    const ttl = Number(process.env.KEYCLOAK_JWKS_TTL_MS ?? 5 * 60_000);
    if (this.cache && Date.now() - this.cache.fetchedAt < ttl) {
      return this.cache.keys;
    }

    const response = await fetch(this.jwksUri!);
    if (!response.ok) {
      throw new UnauthorizedException(
        `تعذّر جلب مفاتيح Keycloak (${response.status})`,
      );
    }
    const body = (await response.json()) as { keys?: JsonWebKey[] };
    const keys = new Map<string, KeyObject>();
    for (const jwk of body.keys ?? []) {
      if (jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
      const key = createPublicKey({ key: jwk, format: 'jwk' });
      if (jwk.kid) keys.set(jwk.kid, key);
    }
    if (keys.size === 0) {
      throw new UnauthorizedException('JWKS لا يحتوي مفاتيح RSA صالحة');
    }
    this.cache = { fetchedAt: Date.now(), keys };
    return keys;
  }
}

/** تحويل claims التوكن إلى :class:`Principal` (أدوار الريلم + أدوار العملاء). */
export function toPrincipal(payload: JwtPayload): Principal {
  const realmRoles: string[] = payload.realm_access?.roles ?? [];
  const resourceAccess = (payload.resource_access ?? {}) as Record<
    string,
    { roles?: string[] }
  >;
  const clientRoles = Object.values(resourceAccess).flatMap(
    (access) => access?.roles ?? [],
  );
  const roles = [...new Set([...realmRoles, ...clientRoles])];
  const academyId =
    typeof payload.academy_id === 'string'
      ? payload.academy_id
      : typeof payload.academyId === 'string'
        ? payload.academyId
        : undefined;

  return {
    subject: String(payload.sub ?? ''),
    username: String(payload.preferred_username ?? payload.sub ?? ''),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    roles,
    permissions: roles.filter((role) => role.includes(':')),
    academyId,
    isAdmin: roles.includes('admin'),
  };
}
