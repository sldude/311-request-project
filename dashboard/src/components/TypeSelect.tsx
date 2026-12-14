"use client";
// Dropdown of request types; choosing one navigates to the same page with ?type=…
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export type TypeOption = { group: string; n: number; open?: number };

type Props = {
  options: TypeOption[]; // shown as "name (n)" or "name (n, k open)"
  current: string | null;
  allLabel: string; // first option, e.g. "All complaints (1,234)"
  baseParams: Record<string, string>; // other URL values to keep (category, metric, days…)
  path: string;
  param?: string; // URL key to set (default "type"; the Performance page uses "dept")
  label?: string; // text before the dropdown (default "Request type")
  allValue?: string; // URL value for the "all" option (default: leave the param out)
};

export default function TypeSelect({ options, current, allLabel, baseParams, path,
  param = "type", label = "Request type", allValue }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const go = (type: string) => {
    const qs = new URLSearchParams(baseParams);
    if (type || allValue) qs.set(param, type || allValue!);
    const s = qs.toString();
    startTransition(() => router.push(s ? `${path}?${s}` : path, { scroll: false }));
  };

  const fmt = (x: number) => x.toLocaleString("en-US");
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-zinc-500">{label}</span>
      <select value={current ?? ""} onChange={(e) => go(e.target.value)}
        className="max-w-xs rounded border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.group} value={o.group}>
            {o.group} ({fmt(o.n)}{o.open !== undefined ? `, ${fmt(o.open)} open` : ""})
          </option>
        ))}
      </select>
      {pending && <span className="text-xs text-zinc-400">loading…</span>}
    </label>
  );
}
