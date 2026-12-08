import { Global, Module } from '@nestjs/common';
import { DbBootstrap } from './db.bootstrap';
import { PgDatabase } from './database';

/**
 * اتصال قاعدة البيانات متاح لكل الوحدات. عند غياب DATABASE_URL يبقى
 * الاتصال معطّلًا وتعمل المتاجر في الذاكرة (وضع التطوير المحلي).
 */
@Global()
@Module({
  providers: [PgDatabase, DbBootstrap],
  exports: [PgDatabase],
})
export class DbModule {}
