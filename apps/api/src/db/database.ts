import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, type QueryResultRow } from 'pg';
import { tenantContext } from './tenant-context';

/**
 * واجهة استعلام بسيطة — تسمح باختبار نفس جمل SQL على Postgres حقيقي
 * (apps/api/src/db/persistence.test.ts) دون ربط المتاجر بمحرك معيّن.
 */
export interface SqlDatabase {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
  /** معاملة على اتصال واحد (BEGIN/COMMIT/ROLLBACK). */
  transaction<T>(fn: (tx: SqlDatabase) => Promise<T>): Promise<T>;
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
    const tenant = tenantContext.getStore();
    if (tenant && this.enabled) {
      // ضبط هوية الأكاديمية محليًا في معاملة قبل الاستعلام → سياسات RLS.
      return this.transaction(async (tx) => {
        await tx.query(
          `SELECT set_config('app.academy_id', $1, true),
                  set_config('app.is_admin', $2, true)`,
          [tenant.academyId ?? '', tenant.isAdmin ? 'true' : 'false'],
        );
        return tx.query<T>(sql, params);
      });
    }

    const pool = this.getPool();
    const result = await pool.query<T>(sql, params as never[]);
    return result.rows;
  }

  async transaction<T>(fn: (tx: SqlDatabase) => Promise<T>): Promise<T> {
    const client = await this.getPool().connect();
    const tx: SqlDatabase = {
      query: async <R extends QueryResultRow = QueryResultRow>(
        sql: string,
        params: unknown[] = [],
      ): Promise<R[]> => {
        const result = await client.query<R>(sql, params as never[]);
        return result.rows;
      },
      // لا معاملات متداخلة حاليًا: تُنفَّذ داخل نفس المعاملة.
      transaction: (inner) => inner(tx),
    };
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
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
