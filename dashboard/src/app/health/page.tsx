// /health — checks the database connection. Always live (never cached).
// Only with `npm run dev`: it names the database user and tables, so the public site answers "not found".
import { SortBody, SortTable, SortTh } from "@/components/SortTable";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { query } from "@/lib/db";

export const metadata = { title: "Health · Baltimore 311" };

type Info = { db_user: string; server_time: Date; as_of: Date | null };
type Sync = { run_id: number; mode: string; finished_at: Date | null; fetched: number; inserted: number; updated: number };
type Rel = { name: string; kind: string; est_rows: string };

async function loadHealth() {
  const t0 = performance.now();
  const [info] = await query<Info>(
    `SELECT current_user AS db_user, now() AS server_time,
            (SELECT max(as_of) FROM mv_ytd_yoy) AS as_of`);
  const [sync] = await query<Sync>(
    `SELECT run_id, mode, finished_at, fetched, inserted, updated
     FROM sync_log ORDER BY run_id DESC LIMIT 1`);
  // Row-count estimates from Postgres statistics (instant, unlike count(*)).
  const rels = await query<Rel>(
    `SELECT c.relname AS name,
            CASE c.relkind WHEN 'm' THEN 'materialized view' WHEN 'r' THEN 'table' END AS kind,
            greatest(c.reltuples, 0)::bigint::text AS est_rows
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('m', 'r')
       AND (c.relname LIKE 'mv\\_%' OR c.relname IN ('requests', 'requests_no_location', 'neighborhoods', 'sr_type_category'))
     ORDER BY c.relname`);
  return { info, sync, rels, ms: Math.round(performance.now() - t0) };
}

const fmt = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York" }) : "—");

async function HealthReport() {
  await connection(); // run at request time, not at build time
  const data = await loadHealth().catch((err: unknown) => ({
    error: err instanceof Error ? err.message : String(err),
  }));
  if ("error" in data) {
    // Show only the error message (no connection details).
    return <p className="font-semibold text-red-700 dark:text-red-400">✗ Database error: {data.error}</p>;
  }
  const { info, sync, rels, ms } = data;

  return (
    <div className="space-y-6">
      <p className="text-lg font-semibold text-green-700 dark:text-green-400">✓ Database connected ({ms} ms for 3 queries)</p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-zinc-500">Logged in as</dt><dd>{info.db_user}</dd>
        <dt className="text-zinc-500">Database time</dt><dd>{fmt(info.server_time)}</dd>
        <dt className="text-zinc-500">Data as of</dt><dd>{info.as_of ? info.as_of.toISOString().slice(0, 10) : "—"}</dd>
        <dt className="text-zinc-500">Last sync</dt>
        <dd>{sync ? `run ${sync.run_id} (${sync.mode}) finished ${fmt(sync.finished_at)}: ${sync.fetched} fetched, +${sync.inserted} new, ${sync.updated} updated` : "—"}</dd>
      </dl>
      <SortTable className="text-sm">
        <thead><tr className="text-left text-zinc-500"><SortTh id="name" text className="pr-8">Table / view</SortTh><SortTh id="kind" text className="pr-8">Kind</SortTh><SortTh id="n" className="text-right">≈ Rows</SortTh></tr></thead>
        <SortBody rows={rels.map((r) => ({
          key: r.name, sort: { name: r.name, kind: r.kind, n: Number(r.est_rows) },
          row: (
            <tr><td className="pr-8 font-mono">{r.name}</td><td className="pr-8">{r.kind}</td>
              <td className="text-right tabular-nums">{Number(r.est_rows).toLocaleString()}</td></tr>
          ),
        }))} />
      </SortTable>
    </div>
  );
}

export default function HealthPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-3xl p-8 space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard health check</h1>
      <Suspense fallback={<p className="text-zinc-500">Connecting to database…</p>}>
        <HealthReport />
      </Suspense>
    </main>
  );
}
