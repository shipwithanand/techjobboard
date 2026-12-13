import postgres from "postgres";

// One Postgres client per server instance. Works with Neon (use the pooled
// connection string) and with a local Postgres for development.
const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;

declare global {
  // Reuse the client across hot reloads in dev.
  var __tjbSql: postgres.Sql | undefined;
}

export const hasDb = () => !!url;

export function db(): postgres.Sql {
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!globalThis.__tjbSql) {
    globalThis.__tjbSql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      // Neon's pooler (PgBouncer, transaction mode) doesn't support prepared statements.
      prepare: false,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require",
      onnotice: () => {},
    });
  }
  return globalThis.__tjbSql;
}

let schemaReady: Promise<void> | null = null;
let schemaFailedAt = 0;

/**
 * Run the idempotent schema with short lock and statement limits. Each ALTER TABLE asks for
 * an exclusive lock on jobs; if a long query holds the table, a waiting ALTER makes every
 * other query queue behind it and the whole site hangs. With lock_timeout it gives up instead.
 */
export async function applySchema(sql: postgres.Sql, lockTimeout = "2s"): Promise<void> {
  const { SCHEMA_SQL } = await import("./schema");
  await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '${lockTimeout}'; set local statement_timeout = '60s'`);
    await tx.unsafe(SCHEMA_SQL);
  });
}

/**
 * The client, after making sure the schema is current (once per server instance).
 * The site can deploy before the collector's next run migrates the database, so
 * reads must not assume new columns already exist.
 */
export async function readyDb(): Promise<postgres.Sql> {
  const sql = db();
  // After a failed attempt (e.g. lock timeout) serve reads anyway; try again a minute later.
  if (!schemaReady && Date.now() - schemaFailedAt < 60_000) return sql;
  schemaReady ??= applySchema(sql)
    .then(() => {
      // Fill jobs.us_states for older rows in the background; reads don't wait for it.
      import("./us-states")
        .then(({ backfillStates }) => backfillStates(sql))
        .catch((e) => console.error("states backfill failed", e));
    })
    .catch((e) => {
      schemaReady = null;
      schemaFailedAt = Date.now();
      console.error("schema check failed", e);
    });
  await schemaReady;
  return sql;
}
