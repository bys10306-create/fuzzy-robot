import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service';
import type { Principal } from './auth.types';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';

const DEV_PRINCIPAL: Principal = {
  subject: 'dev-user',
  username: 'dev',
  roles: ['admin'],
  permissions: ['*'],
  isAdmin: true,
};

interface HttpRequestView {
  headers: Record<string, string | string[] | undefined>;
  body?: { academyId?: unknown } | null;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
  user?: Principal;
}

/**
 * حارس عام لكل المسارات:
 *  1. يتحقق من توكن Bearer عبر Keycloak (إلا المسارات العامة).
 *  2. يفحص الأذونات المطلوبة بـ @RequirePermissions.
 *  3. يمنع الوصول إلى أكاديمية أخرى إذا كان التوكن يحمل academy_id.
 *
 * بلا KEYCLOAK_ISSUER يعمل بوضع التطوير بهوية admin افتراضية.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<HttpRequestView>();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!this.auth.enabled) {
      request.user = DEV_PRINCIPAL;
      return true;
    }
    if (isPublic) {
      return true;
    }

    const [scheme, token] = String(request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException('ترويسة Authorization: Bearer مطلوبة');
    }

    const principal = await this.auth.verifyToken(token);
    request.user = principal;

    const required =
      this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (
      required.length > 0 &&
      !principal.isAdmin &&
      !required.every((permission) => principal.permissions.includes(permission))
    ) {
      throw new ForbiddenException(
        `لا تملك الصلاحية المطلوبة: ${required.join(', ')}`,
      );
    }

    this.assertAcademyScope(principal, request);
    return true;
  }

  private assertAcademyScope(
    principal: Principal,
    request: HttpRequestView,
  ): void {
    const requested =
      request.body?.academyId ??
      request.query?.academyId ??
      request.params?.academyId;
    if (requested === undefined || principal.isAdmin) {
      return;
    }
    if (!principal.academyId) {
      throw new ForbiddenException('التوكن لا يحمل academy_id');
    }
    if (String(requested) !== principal.academyId) {
      throw new ForbiddenException('لا يمكنك الوصول إلى أكاديمية أخرى');
    }
  }
}
