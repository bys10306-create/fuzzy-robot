import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Principal } from './auth.types';

/** يحقن هوية المستخدم الحالي في معامل المتحكم: `@CurrentUser() user: Principal`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal =>
    context.switchToHttp().getRequest().user,
);
