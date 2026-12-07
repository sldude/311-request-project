// Small building blocks shared by all pages.
import Link from "next/link";
import { CATEGORIES, DEFAULT_CATEGORY, type CategoryId } from "@/lib/categories";
import { fmtChange } from "@/lib/format";

/** Build a URL from a path and query values, leaving out empty values and defaults. */
export function href(path: string, params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "" || (k === "category" && v === DEFAULT_CATEGORY)) continue;
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}

/** Pill buttons; `options` are [value, label] pairs, `link` builds each button's URL. */
export function Pills<T extends string>({ options, current, link, label }:
  { options: readonly (readonly [T, string])[]; current: T; link: (v: T) => string; label: string }) {
  return (
    <nav className="flex flex-wrap gap-1 text-sm" aria-label={label}>
      {options.map(([v, text]) => (
        <Link key={v} href={link(v)} scroll={false}
          className={`rounded-full border px-3 py-1 ${v === current
            ? "border-blue-600 bg-blue-600 text-white"
            : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}>
          {text}
        </Link>
      ))}
    </nav>
  );
}

export function CategoryFilter({ current, link }: { current: CategoryId; link: (c: CategoryId) => string }) {
  return (
    <div className="space-y-1">
      <Pills label="Category" current={current} link={link} options={CATEGORIES.map((c) => [c.id, c.label] as const)} />
      <Link href="/about#types" className="block text-xs text-blue-700 hover:underline sm:text-right dark:text-blue-400">
        What&apos;s in each category?
      </Link>
    </div>
  );
}

export function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums">{value}</span>
        {warn && <span className="cursor-help text-amber-500" title={warn}>⚠</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

export function Card({ title, note, className, children }:
  { title: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 ${className ?? ""}`}>
      <h2 className="font-semibold">{title}</h2>
      {note ? <p className="mb-3 text-xs text-zinc-500">{note}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}

/** Year-over-year change, red = more requests, green = fewer. */
export function Change({ x }: { x: number }) {
  const color = x > 0.005 ? "text-red-600 dark:text-red-400" : x < -0.005 ? "text-green-600 dark:text-green-400" : "";
  return <span className={color}>{fmtChange(x)}</span>;
}

export function NewBadge({ prev }: { prev: number }) {
  return (
    <span className="rounded bg-sky-100 px-1.5 text-xs text-sky-800 dark:bg-sky-950 dark:text-sky-300"
      title={`Only ${prev} last year: too few to compare`}>new</span>
  );
}

export const GAP_NOTE =
  "The city's 2025 source file is missing roughly two-thirds of April–May 2025 requests, " +
  "so changes versus last year are overstated.";

// Below this many requests last year, a % change means little → show "new" instead.
export const MIN_PREV = 50;
