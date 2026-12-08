import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tenantContext } from '../db/tenant-context';
import type { Principal } from './auth.types';

/**
 * يغلّف معالجة الطلب بسياق الأكاديمية المستخرجة من التوكن، فتضبط استعلامات
 * Postgres `app.academy_id`/`app.is_admin` وتطبّق سياسات RLS.
 * يعمل بعد AuthGuard (الذي يضع request.user).
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ user?: Principal }>();
    const user = request.user;
    const data = {
      academyId: user?.academyId,
      isAdmin: user?.isAdmin ?? false,
    };

    // السياق يُثبَّت حول الاشتراك الفعلي (وليس إنشاء Observable فقط)، لأن
    // معالج المسار يعمل عند الاشتراك لا عند الإنشاء.
    return new Observable((subscriber) => {
      let subscription: { unsubscribe: () => void } | undefined;
      tenantContext.run(data, () => {
        subscription = next.handle().subscribe(subscriber);
      });
      return () => subscription?.unsubscribe();
    });
  }
}
