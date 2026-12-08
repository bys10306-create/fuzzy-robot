import { AsyncLocalStorage } from 'node:async_hooks';

/** هوية الطلب الحالي لحملها إلى استعلامات قاعدة البيانات (RLS). */
export interface TenantContext {
  academyId?: string;
  isAdmin: boolean;
}

/**
 * سياق غير متزامن لكل طلب HTTP. يملؤه اعتراض (interceptor) بعد المصادقة،
 * ويقرأه اتصال Postgres ليضبط `app.academy_id` و`app.is_admin` محليًا في
 * المعاملة قبل كل استعلام.
 */
export const tenantContext = new AsyncLocalStorage<TenantContext>();
