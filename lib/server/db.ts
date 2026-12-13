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

/**
 * The client, after making sure the schema is current (once per server instance).
 * The site can deploy before the collector's next run migrates the database, so
 * reads must not assume new columns already exist.
 */
export async function readyDb(): Promise<postgres.Sql> {
  const sql = db();
  schemaReady ??= import("./schema")
    .then(({ SCHEMA_SQL }) => sql.unsafe(SCHEMA_SQL))
    .then(() => import("./us-states").then(({ backfillStates }) => backfillStates(sql)))
    .then(() => undefined)
    .catch((e) => {
      schemaReady = null;
      console.error("schema check failed", e);
    });
  await schemaReady;
  return sql;
}
