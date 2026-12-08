import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, type QueryResultRow } from 'pg';

/**
 * واجهة استعلام بسيطة — تسمح باختبار نفس جمل SQL على Postgres حقيقي
 * (apps/api/src/db/persistence.test.ts) دون ربط المتاجر بمحرك معيّن.
 */
export interface SqlDatabase {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
}

/**
 * اتصال Postgres للتطبيق.
 *
 * إن لم يُضبط `DATABASE_URL` يبقى المتجر معطّلًا وتعمل المتاجر في الذاكرة
 * (وضع التطوير الحالي بلا Docker). عند ضبطه تُستخدم الجداول الفعلية.
 */
@Injectable()
export class PgDatabase implements SqlDatabase, OnModuleDestroy {
  private readonly connectionString: string | undefined;
  private pool?: Pool;

  constructor() {
    this.connectionString = process.env.DATABASE_URL;
  }

  get enabled(): boolean {
    return Boolean(this.connectionString);
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const pool = this.getPool();
    const result = await pool.query<T>(sql, params as never[]);
    return result.rows;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
    this.pool = undefined;
  }

  private getPool(): Pool {
    if (!this.connectionString) {
      throw new Error('DATABASE_URL غير مضبوط');
    }
    this.pool ??= new Pool({ connectionString: this.connectionString });
    return this.pool;
  }
}
