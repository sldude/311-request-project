// Search page ("/search"): find individual requests by number, address and filters.
// A plain GET form, so every search is a shareable URL:
//   ?q=<request number or address> &type=<type group> &nsa=<id> &status=open|closed
//   &from=YYYY-MM-DD &to=YYYY-MM-DD &before=<created timestamptz>|<number>  (next page)
//   &addr=<exact cleaned address>  (chosen from the suggestions)
// Address search has two steps, to keep the search space small: typed text first
// matches the address list (mv_addresses), then only the chosen address's requests are read.
import Link from "next/link";
import { Suspense } from "react";
import { SortBody, SortTable, SortTh } from "@/components/SortTable";
import { Card, href } from "@/components/ui";
import { normalizeAddress, parseRequestNumber } from "@/lib/address";
import { fmtHours } from "@/lib/format";
import { getNsaList } from "@/lib/neighborhood-data";
import { allowSearch } from "@/lib/rate-limit";
import {
  PAGE_SIZE, SUGGESTION_LIMIT, getAddressSuggestions, getTypeGroups, isNarrow, searchRequests,
  type AddressSuggestion, type SearchFilters,
} from "@/lib/search-data";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").trim();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_ADDRESS = 3; // trigram search needs at least 3 characters

export default function SearchPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <div>
        <h1 className="text-2xl font-semibold">Search requests</h1>
        <p className="text-sm text-zinc-500">
          Look up a request by its number, see everything reported at an address, or browse by type and neighborhood.
        </p>
      </div>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Search searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Search({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [groups, nsas] = await Promise.all([getTypeGroups(), getNsaList()]);

  // --- Read and clean the form values --------------------------------------
  const q = one(sp.q);
  const number = q ? parseRequestNumber(q) : null;
  const address = q && !number ? normalizeAddress(q) : null;
  const group = groups.includes(one(sp.type)) ? one(sp.type) : null;
  const nsaId = Number(one(sp.nsa));
  const nsa = nsas.some((n) => n.id === nsaId) ? nsaId : null;
  const status = one(sp.status) === "open" || one(sp.status) === "closed" ? (one(sp.status) as "open" | "closed") : null;
  const from = DATE.test(one(sp.from)) ? one(sp.from) : null;
  const to = DATE.test(one(sp.to)) ? one(sp.to) : null;
  const [bTs, bNum] = one(sp.before).split("|");
  const before = bTs && bNum ? { created: bTs, num: bNum } : null;

  const searched = Object.keys(sp).length > 0;
  const tooShort = !!address && address.length < MIN_ADDRESS;

  // Too many searches in a minute: show the form and a message, but don't query.
  const limited = searched && !(await allowSearch());

  // Address step 1: which addresses match the text? (skipped once one is chosen via ?addr=)
  const addrParam = one(sp.addr);
  let chosen = addrParam && normalizeAddress(addrParam) === addrParam ? addrParam : null;
  let suggestions: AddressSuggestion[] = [];
  if (address && !tooShort && !chosen && !limited) {
    suggestions = await getAddressSuggestions(address, nsa);
    if (suggestions.length === 1) chosen = suggestions[0].key; // only one: go straight to it
  }
  const choosing = !!address && !tooShort && !chosen && !limited; // show the address list, not requests

  const filters: SearchFilters = { number, address: chosen, group, nsa, status, from, to, before };
  const narrow = isNarrow(filters);

  // Run the search; a failure becomes a message instead of an error page.
  const outcome = searched && !limited && narrow && !tooShort && !choosing
    ? await searchRequests(filters).then(
      (r) => ({ result: r, error: null }),
      (e: Error) => ({
        result: null,
        error: /timeout|cancel/i.test(e.message)
          ? "That search took too long. Add a neighborhood, a type or a date range to narrow it down."
          : "Search failed. Please try again.",
      }))
    : { result: null, error: null };
  const { result, error } = outcome;

  const input = "rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
  const label = "flex flex-col gap-1 text-xs text-zinc-500";
  const filtersKept = { q: q || undefined, type: group ?? undefined, nsa: nsa ?? undefined, status: status ?? undefined,
    from: from ?? undefined, to: to ?? undefined };
  const keep = { ...filtersKept, addr: chosen && addrParam ? chosen : undefined };
  const last = result?.rows.at(-1);

  return (
    <>
      <form action="/search" method="get"
        className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <label className={label}>
          Request number or address
          <input name="q" defaultValue={q} placeholder="e.g. 26-01025521  or  4115 Shannon Dr  or  33rd St"
            className={`${input} w-full text-base`} autoFocus={!searched} />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className={label}>
            Request type
            <select name="type" defaultValue={group ?? ""} className={`${input} max-w-xs`}>
              <option value="">Any type</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className={label}>
            Neighborhood
            <select name="nsa" defaultValue={nsa ?? ""} className={`${input} max-w-xs`}>
              <option value="">Any neighborhood</option>
              {nsas.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </label>
          <label className={label}>
            Status
            <select name="status" defaultValue={status ?? ""} className={input}>
              <option value="">Any</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <label className={label}>From<input type="date" name="from" defaultValue={from ?? ""} className={input} /></label>
          <label className={label}>To<input type="date" name="to" defaultValue={to ?? ""} className={input} /></label>
          <button type="submit" className="rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
            Search
          </button>
          {searched && <Link href="/search" className="py-1.5 text-sm text-zinc-500 hover:underline">Clear</Link>}
        </div>
      </form>

      {choosing && (
        <Card title={suggestions.length === 0 ? `No addresses contain “${address}”` : "Pick an address"}
          note={suggestions.length === 0
            ? "Check the spelling, or try fewer words (e.g. just the street name)."
            : `${suggestions[0].total > SUGGESTION_LIMIT
              ? `${suggestions[0].total.toLocaleString("en-US")} addresses contain “${address}”; showing the ${SUGGESTION_LIMIT} with the most requests. Add a house number to narrow it down.`
              : `${suggestions.length} addresses contain “${address}”.`}${nsa ? " Only addresses usually in the chosen neighborhood." : ""} Counts are all requests ever, before other filters.`}>
          {suggestions.length > 0 && (
            <div className="overflow-x-auto">
              <SortTable key={`${address}-${nsa}`}>
                <thead>
                  <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                    <SortTh id="address" text className="py-1 pr-3">Address</SortTh><SortTh id="nsa" text className="pr-3">Neighborhood</SortTh>
                    <SortTh id="n" className="pr-3 text-right">Requests</SortTh><SortTh id="open" className="pr-3 text-right">Open</SortTh>
                    <SortTh id="last" className="text-right">Latest</SortTh>
                  </tr>
                </thead>
                <SortBody rows={suggestions.map((s) => ({
                  key: s.key, sort: { address: s.key, nsa: s.nsaName, n: s.n, open: s.open, last: s.last },
                  row: (
                    <tr className="border-b border-zinc-100 dark:border-zinc-900">
                      <td className="py-1 pr-3">
                        <Link href={href("/search", { ...filtersKept, addr: s.key })}
                          className="text-blue-700 hover:underline dark:text-blue-400">{s.key}</Link>
                        {s.key === address && <span className="ml-2 rounded bg-sky-100 px-1.5 text-xs text-sky-800 dark:bg-sky-950 dark:text-sky-300">exact match</span>}
                      </td>
                      <td className="pr-3">{s.nsaName ?? <span className="text-zinc-400">—</span>}</td>
                      <td className="pr-3 text-right tabular-nums">{s.n.toLocaleString("en-US")}</td>
                      <td className="pr-3 text-right tabular-nums">{s.open.toLocaleString("en-US")}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{s.last}</td>
                    </tr>
                  ),
                }))} />
              </SortTable>
            </div>
          )}
        </Card>
      )}

      {chosen && address && (
        <p className="text-sm">
          Requests at <b>{chosen}</b>
          {addrParam && <> · <Link href={href("/search", filtersKept)} className="text-blue-700 hover:underline dark:text-blue-400">
            other addresses matching “{address}”</Link></>}
        </p>
      )}

      {limited && <p className="text-sm text-red-600">Too many searches. Please wait a minute and try again.</p>}
      {searched && !limited && !narrow && !tooShort && !choosing && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Enter a request number or address, or pick a request type or neighborhood. Status and dates only narrow those down.
        </p>
      )}
      {tooShort && <p className="text-sm text-amber-700 dark:text-amber-400">Type at least {MIN_ADDRESS} letters or numbers of the address.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {result && (
        <Card title={result.rows.length === 0 ? "No matching requests"
          : `${result.more ? `${PAGE_SIZE}+` : result.rows.length} ${result.rows.length === 1 ? "request" : "requests"}${before ? " (older results)" : ""}`}
          note={`${chosen ? `Requests at ${chosen} (addresses are standardized, e.g. STREET → ST). ` : ""}Newest first.` +
            (result.more || before ? " Clicking a column heading sorts the rows on this page only, not all matches." : "")}>
          {result.rows.length > 0 && (
            <div className="overflow-x-auto">
              <SortTable key={JSON.stringify([keep, before])} initial={{ id: "created", dir: "desc" }}>
                <thead>
                  <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                    <SortTh id="num" text className="py-1 pr-3">Number</SortTh><SortTh id="type" text className="pr-3">Type</SortTh>
                    <SortTh id="address" text className="pr-3">Address</SortTh><SortTh id="nsa" text className="pr-3">Neighborhood</SortTh>
                    <SortTh id="created" text first="desc" className="pr-3">Created</SortTh><SortTh id="status" text className="pr-3">Status</SortTh>
                    <SortTh id="hrs" className="text-right">Time to close</SortTh>
                  </tr>
                </thead>
                <SortBody rows={result.rows.map((r) => ({
                  key: r.num,
                  sort: { num: r.num, type: r.type, address: r.address, nsa: r.nsaName, created: r.created, status: r.status, hrs: r.closeHrs },
                  row: (
                    <tr className="border-b border-zinc-100 align-top dark:border-zinc-900">
                      <td className="whitespace-nowrap py-1 pr-3">
                        <Link href={`/requests/${r.num}`} className="text-blue-700 hover:underline dark:text-blue-400">{r.num}</Link>
                      </td>
                      <td className="pr-3">{r.type}</td>
                      <td className="pr-3">{r.address ?? <span className="text-zinc-400">no address</span>}</td>
                      <td className="pr-3">
                        {r.nsaId ? <Link href={`/neighborhoods/${r.nsaId}`} className="hover:underline">{r.nsaName}</Link>
                          : <span className="text-zinc-400">—</span>}
                      </td>
                      <td className="whitespace-nowrap pr-3 tabular-nums">{r.created}</td>
                      <td className="pr-3">
                        <span className={r.status?.startsWith("Closed") ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}>
                          {r.status ?? "—"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">{r.closeHrs === null ? "—" : fmtHours(r.closeHrs)}</td>
                    </tr>
                  ),
                }))} />
              </SortTable>
            </div>
          )}
          {(result.more || before) && (
            <div className="mt-3 flex gap-4 text-sm">
              {before && <Link href={href("/search", keep)} className="text-blue-700 hover:underline dark:text-blue-400">← Newest</Link>}
              {result.more && last && (
                <Link href={href("/search", { ...keep, before: `${last.createdUtc}|${last.num}` })}
                  className="text-blue-700 hover:underline dark:text-blue-400">Older results →</Link>
              )}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
