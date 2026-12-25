import pg from "pg";
import { migrations } from "./schema.ts";

const migrationLock = 727001;
const undefinedTable = "42P01";

export interface Db {
  query<Row>(text: string, params?: unknown[]): Promise<Row[]>;
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

export function serverDb(connectionString: string): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 4,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return {
    async query<Row>(text: string, params: unknown[] = []) {
      const result = await pool.query(text, params);
      return result.rows as Row[];
    },
    async exec(text) {
      await pool.query(text);
    },
    close: () => pool.end(),
  };
}

function appliedMigrations(db: Db): Promise<{ version: number }[]> {
  return db.query("SELECT version FROM schema_migrations");
}

export async function migrate(db: Db): Promise<void> {
  const applied = await appliedMigrations(db).catch(async (error: unknown) => {
    if ((error as { code?: string }).code !== undefinedTable) throw error;
    await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    return appliedMigrations(db);
  });
  const done = new Set(applied.map((row) => row.version));
  for (const [index, sql] of migrations.entries()) {
    if (done.has(index)) continue;
    await db.exec(`DO $migrate$ BEGIN
      PERFORM pg_advisory_xact_lock(${String(migrationLock)});
      IF EXISTS (SELECT FROM schema_migrations WHERE version = ${String(index)})
        THEN RETURN;
      END IF;
      EXECUTE $migration$${sql}$migration$;
      INSERT INTO schema_migrations (version) VALUES (${String(index)});
    END $migrate$`);
  }
}
