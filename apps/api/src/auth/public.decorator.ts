import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** مسار متاح بلا مصادقة (مثل /health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
