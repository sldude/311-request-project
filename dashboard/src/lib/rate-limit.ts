// Limits how often one visitor can search. Search is the only page that reads the full
// request tables for whatever a visitor types, so a script could keep the database busy.
// Counts are kept in memory: each running copy of the site has its own, so the limit is
// approximate. The firm limits are in the database (connection cap and query timeout for
// dashboard_ro, set by pipeline/db_setup.py and dashboard_setup.py).
import "server-only";
import { headers } from "next/headers";
import { connection } from "next/server";

export const SEARCHES_PER_MINUTE = 30;
const WINDOW_MS = 60_000;
const MAX_VISITORS = 10_000; // keeps memory bounded

const visitors = new Map<string, { start: number; n: number }>();

/** Count one search by this visitor; false = over the limit, so don't run it. */
export async function allowSearch(): Promise<boolean> {
  await connection(); // count only the real visit, not Next.js's render ahead of it
  const h = await headers();
  // Vercel sets these itself, so a visitor can't fake them there.
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const now = Date.now();
  const v = visitors.get(ip);
  if (v && now - v.start < WINDOW_MS) return ++v.n <= SEARCHES_PER_MINUTE;

  if (visitors.size >= MAX_VISITORS) {
    for (const [k, x] of visitors) if (now - x.start >= WINDOW_MS) visitors.delete(k);
    if (visitors.size >= MAX_VISITORS) visitors.clear();
  }
  visitors.set(ip, { start: now, n: 1 });
  return true;
}
