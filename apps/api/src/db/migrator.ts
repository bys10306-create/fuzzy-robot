import type { SqlDatabase } from './database';

export interface Migration {
  /** معرّف فريد (مثل 001_api_core) يُسجَّل في schema_migrations. */
  version: string;
  sql: string;
}

const MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     VARCHAR(50) PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;

/**
 * يطبّق الترحيلات غير المطبّقة بالترتيب، كل واحد داخل معاملة:
 * إما يُطبَّق SQL ويُسجَّل الإصدار معًا، أو يُلغى كل شيء عند الفشل.
 */
export async function runMigrations(
  db: SqlDatabase,
  migrations: Migration[],
): Promise<string[]> {
  await db.query(MIGRATIONS_TABLE);

  const rows = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations',
  );
  const applied = new Set(rows.map((row) => row.version));

  const executed: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.version)) {
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.query(migration.sql);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [
        migration.version,
      ]);
    });
    executed.push(migration.version);
  }
  return executed;
}
