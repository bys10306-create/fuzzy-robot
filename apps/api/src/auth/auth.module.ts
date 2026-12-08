import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { TenantContextInterceptor } from './tenant-context.interceptor';

/**
 * المصادقة والصلاحيات: الحارس عام على كل المسارات، والمسارات العامة
 * تُعلَّم بـ @Public(). الأذونات تُطلب بـ @RequirePermissions(...).
 * بعده يعمل اعتراض سياق الأكاديمية لاستعلامات Postgres.
 */
@Module({
  providers: [
    AuthService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}
