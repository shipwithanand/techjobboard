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
 * an exclusive lock on jobs, even when the column already exists; if a long query holds the
 * table, a waiting ALTER makes every other query queue behind it and the whole site hangs.
 * So: skip entirely when the database already has this exact schema (a plain read, no locks),
 * and when it must run, give up after lockTimeout instead of waiting.
 */
export async function applySchema(sql: postgres.Sql, lockTimeout = "2s"): Promise<void> {
  const { SCHEMA_SQL } = await import("./schema");
  const version = schemaVersion(SCHEMA_SQL);
  if ((await appliedSchemaVersion(sql)) === version) return;
  await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '${lockTimeout}'; set local statement_timeout = '60s'`);
    await tx.unsafe(SCHEMA_SQL);
    await tx.unsafe(`create table if not exists schema_version (id int primary key default 1 check (id = 1), version text not null, applied_at timestamptz not null default now())`);
    await tx`insert into schema_version (id, version) values (1, ${version})
             on conflict (id) do update set version = excluded.version, applied_at = now()`;
  });
}

/** Short fingerprint of the schema text; changes whenever SCHEMA_SQL changes. */
export function schemaVersion(schemaSql: string): string {
  let h = 2166136261;
  for (let i = 0; i < schemaSql.length; i++) h = Math.imul(h ^ schemaSql.charCodeAt(i), 16777619) >>> 0;
  return `${schemaSql.length}-${h.toString(16)}`;
}

async function appliedSchemaVersion(sql: postgres.Sql): Promise<string | null> {
  try {
    const [row] = await sql<{ version: string }[]>`select version from schema_version where id = 1`;
    return row?.version ?? null;
  } catch {
    return null; // table not there yet (first run on this database)
  }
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
