import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PgDatabase } from './database';
import { ensureApiSchema } from './schema';

/** يهيّئ الجداول عند الإقلاع حين يكون Postgres مضبوطًا. */
@Injectable()
export class DbBootstrap implements OnModuleInit {
  private readonly logger = new Logger(DbBootstrap.name);

  constructor(@Inject(PgDatabase) private readonly db: PgDatabase) {}

  async onModuleInit(): Promise<void> {
    if (!this.db.enabled) {
      this.logger.log('DATABASE_URL غير مضبوط — المتاجر تعمل في الذاكرة.');
      return;
    }
    await ensureApiSchema(this.db);
    this.logger.log('مخطط API جاهز على Postgres.');
  }
}
