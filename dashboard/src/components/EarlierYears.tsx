"use client";
// The "Earlier years" menu of YearPicker; choosing a year opens its link.
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export default function EarlierYears({ options, current }: { options: { year: number; href: string }[]; current: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const picked = options.some((o) => o.year === current);

  return (
    <span className="flex items-center gap-2 text-sm">
      <select aria-label="Earlier years" value={picked ? current : ""}
        onChange={(e) => {
          const o = options.find((x) => x.year === Number(e.target.value));
          if (o) startTransition(() => router.push(o.href, { scroll: false }));
        }}
        className={`rounded-full border px-3 py-1 ${picked
          ? "border-blue-600 bg-blue-600 text-white"
          : "border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-950"}`}>
        <option value="" disabled>Earlier years</option>
        {options.map((o) => (
          <option key={o.year} value={o.year} className="bg-white text-black dark:bg-zinc-900 dark:text-white">{o.year}</option>
        ))}
      </select>
      {pending && <span className="text-xs text-zinc-400">loading…</span>}
    </span>
  );
}
