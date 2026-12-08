/** هوية المستخدم المستخرجة من توكن Keycloak بعد التحقق. */
export interface Principal {
  /** `sub` — المعرّف الثابت للمستخدم. */
  subject: string;
  username: string;
  email?: string;
  /** كل الأدوار: أدوار الريلم + أدوار العملاء. */
  roles: string[];
  /** أذونات بصيغة `resource:action` (مثل player:write) مستخرجة من الأدوار. */
  permissions: string[];
  /** الأكاديمية التي ينتمي إليها المستخدم (claim اختياري `academy_id`). */
  academyId?: string;
  /** `admin` يتجاوز فحص الأذونات ونطاق الأكاديمية. */
  isAdmin: boolean;
}
