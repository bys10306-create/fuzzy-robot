import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'requiredPermissions';

/**
 * أذونات مطلوبة للوصول (كلها إلزامية)، بصيغة `resource:action`
 * مثل `player:write`. `admin` يتجاوزها.
 */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
