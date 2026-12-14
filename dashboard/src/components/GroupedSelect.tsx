"use client";
// Dropdown with option groups; choosing one navigates to `path` with ?<param>=<id>.
// Options whose group is "" are listed without a group heading.
import { useRouter } from "next/navigation";
import { useTransition } from "react";

type Props = {
  options: readonly { id: string; label: string; group: string }[];
  current: string;
  param: string;
  path: string;
  baseParams: Record<string, string>; // other URL values to keep
  label: string;
};

export default function GroupedSelect({ options, current, param, path, baseParams, label }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const groups = [...new Set(options.map((o) => o.group))];

  const go = (v: string) => {
    const qs = new URLSearchParams(baseParams);
    qs.set(param, v);
    startTransition(() => router.push(`${path}?${qs}`, { scroll: false }));
  };

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-zinc-500">{label}</span>
      <select value={current} onChange={(e) => go(e.target.value)}
        className="max-w-xs rounded border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900">
        {groups.map((g) => {
          const items = options.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.id}>{o.label}</option>);
          return g ? <optgroup key={g} label={g}>{items}</optgroup> : items;
        })}
      </select>
      {pending && <span className="text-xs text-zinc-400">loading…</span>}
    </label>
  );
}
