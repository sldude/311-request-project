// /requests/<number>: everything the city publishes about one service request.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import RequestMap from "@/components/RequestMap";
import { Card } from "@/components/ui";
import { parseRequestNumber } from "@/lib/address";
import { categoryInfo, CATEGORIES, type CategoryId } from "@/lib/categories";
import { fmtHours } from "@/lib/format";
import { getRequest } from "@/lib/search-data";

type Params = Promise<{ num: string }>;

export default function RequestPage({ params }: { params: Params }) {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Request params={params} />
      </Suspense>
    </main>
  );
}

/** "2026-11-03 13:46" → "Nov 3, 2026, 1:46 PM" (already Baltimore local time). */
function fmtLocal(s: string | null): string {
  if (!s) return "—";
  const [d, t] = s.split(" ");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return new Date(y, mo - 1, da, h, mi).toLocaleString("en-US",
    { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-zinc-100 py-1.5 text-sm last:border-0 dark:border-zinc-900">
      <dt className="w-40 shrink-0 text-zinc-500">{k}</dt>
      <dd className="min-w-0 break-words">{v ?? <span className="text-zinc-400">—</span>}</dd>
    </div>
  );
}

async function Request({ params }: { params: Params }) {
  const num = parseRequestNumber(decodeURIComponent((await params).num));
  if (!num) notFound();
  const r = await getRequest(num);
  if (!r) notFound();

  const closed = r.status?.startsWith("Closed") ?? false;
  const cat = CATEGORIES.some((c) => c.id === r.category) ? categoryInfo(r.category as CategoryId).label : null;

  return (
    <>
      <div>
        <Link href="/search" className="text-sm text-zinc-500 hover:underline">← Search</Link>
        <h1 className="mt-1 text-2xl font-semibold">{r.type}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
          <span className="font-mono text-zinc-500">{r.num}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${closed
            ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300"
            : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"}`}>{r.status ?? "No status"}</span>
          {r.closeHrs !== null && <span className="text-zinc-500">closed in {fmtHours(r.closeHrs)}</span>}
        </div>
      </div>

      {(r.tsSuspect || r.isDeleted || r.locationSource === "address_match") && (
        <ul className="space-y-1 rounded border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {r.isDeleted && <li>The city has marked this request as deleted; it is left out of all dashboard totals.</li>}
          {r.tsSuspect && <li>Since August 2026 the city&apos;s data mislabels some times; these were corrected by +5 hours
            and may still be off by a few hours for this request.</li>}
          {r.locationSource === "address_match" && <li>The city gave no map location for this request; the pin is
            estimated from other requests at the same address.</li>}
        </ul>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card title="Request">
          <dl>
            <Row k="Type" v={r.type} />
            {r.group !== r.type && <Row k="Type group" v={r.group} />}
            <Row k="Category" v={cat} />
            <Row k="Department" v={r.department} />
            <Row k="Agency (as recorded)" v={r.agency} />
            <Row k="Received by" v={r.method} />
            <Row k="Status" v={r.status} />
            <Row k="Last activity" v={r.lastActivity} />
            <Row k="Outcome" v={r.outcome} />
          </dl>
        </Card>
        <Card title="Timeline" note="Baltimore local time">
          <dl>
            <Row k="Created" v={fmtLocal(r.created)} />
            <Row k="Due" v={fmtLocal(r.due)} />
            <Row k="Status changed" v={fmtLocal(r.statusDate)} />
            <Row k="Last activity" v={fmtLocal(r.lastActivityDate)} />
            <Row k="Closed" v={fmtLocal(r.closed)} />
            <Row k="Time to close" v={r.closeHrs === null ? null : fmtHours(r.closeHrs)} />
          </dl>
        </Card>
      </div>

      <Card title="Location">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <dl>
            <Row k="Address" v={r.address} />
            <Row k="ZIP code" v={r.zip} />
            <Row k="Neighborhood" v={r.nsaId
              ? <Link href={`/neighborhoods/${r.nsaId}`} className="text-blue-700 hover:underline dark:text-blue-400">{r.nsaName}</Link>
              : r.lat === null ? "No map location" : "Outside every neighborhood"} />
            {r.neighborhoodText && r.neighborhoodText !== r.nsaName && <Row k="Neighborhood (as recorded)" v={r.neighborhoodText} />}
            <Row k="Council district" v={r.councilDistrict} />
            <Row k="Police district / post" v={[r.policeDistrict, r.policePost].filter(Boolean).join(" / ") || null} />
          </dl>
          {r.lat !== null && r.lon !== null
            ? <RequestMap lat={r.lat} lon={r.lon} open={!closed} />
            : <p className="text-sm text-zinc-500">The city&apos;s data has no map location for this request.</p>}
        </div>
      </Card>

      <p className="text-xs text-zinc-500">
        Source: Baltimore City 311 data ({r.source === "api" ? "Open Baltimore live feed" : `yearly file ${r.source}`}).
        Internal record id {r.recordId ?? "—"}.
      </p>
    </>
  );
}
