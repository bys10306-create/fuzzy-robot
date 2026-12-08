import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

/**
 * المصادقة والصلاحيات: الحارس عام على كل المسارات، والمسارات العامة
 * تُعلَّم بـ @Public(). الأذونات تُطلب بـ @RequirePermissions(...).
 */
@Module({
  providers: [
    AuthService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}
