// Database access for the dashboard. Server-only: importing this from a
// Client Component is a build error, so credentials never reach the browser.
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { attachDatabasePool } from "@vercel/functions";
import { Pool, type QueryResultRow } from "pg";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} (see dashboard/.env.example)`);
  return v;
}

// AWS's certificate bundle for RDS in us-east-2: lets us check we're really
// talking to our RDS instance, not just that the connection is encrypted.
const RDS_CA = readFileSync(path.join(process.cwd(), "certs", "rds-us-east-2-bundle.crt"), "utf8");

function makePool(): Pool {
  const pool = new Pool({
    host: env("DB_HOST"),
    port: Number(process.env.DB_PORT ?? 5432),
    database: env("DB_NAME"),
    user: env("DB_USER"), // dashboard_ro: SELECT only
    password: env("DB_PASSWORD"),
    ssl: { ca: RDS_CA, rejectUnauthorized: true },
    max: 2, // t4g.micro has few connections to spare
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 5_000, // Postgres cancels any query running > 5 s (same as the role's own limit)
    // If the network drops a connection, no answer (not even a timeout) ever arrives. Give up
    // and discard it, or it would block one of the few pool slots and fail later pages.
    query_timeout: 7_000,
    keepAlive: true,
    application_name: "311-dashboard",
  });
  // Vercel pauses the server between visits, so the idle timer above would never fire and unused
  // connections would pile up to the role's limit. This keeps it awake until they are closed.
  attachDatabasePool(pool);
  // The database also closes connections left idle (idle_session_timeout, pipeline/db_setup.py).
  // The pool then drops them; without a listener Node would treat that as a crash.
  pool.on("error", (e) => console.warn(`Idle database connection closed: ${e.message}`));
  return pool;
}

// Keep one pool across dev-server hot reloads (otherwise each edit opens new connections).
const g = globalThis as unknown as { __dbPool?: Pool };
const pool = g.__dbPool ?? (g.__dbPool = makePool());

/** Run a parameterized query ($1, $2, ...) and return its rows. */
export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query<T>(sql, params);
  return res.rows;
}
