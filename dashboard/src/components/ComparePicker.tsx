"use client";
// Directions, the picked neighborhoods as coloured chips (× removes), and a type-to-search
// box that adds one. Every change navigates to /compare with the new ?ids= (see lib/compare.ts).
import { useRouter } from "next/navigation";
import { useId, useMemo, useState, useTransition } from "react";
import { COMPARE_COLORS, COMPARE_MAX, pickedCount, slotsParam, toggleSlot, type Slots } from "@/lib/compare";

type Props = {
  list: { id: number; name: string }[];
  slots: Slots;
  baseParams: Record<string, string>; // other URL values to keep (category, year, scale)
};

const MAX_SUGGESTIONS = 8;

export function compareUrl(slots: Slots, baseParams: Record<string, string>) {
  const qs = new URLSearchParams(baseParams);
  const ids = slotsParam(slots);
  if (ids) qs.set("ids", ids);
  const s = qs.toString();
  return s ? `/compare?${s}` : "/compare";
}

export default function ComparePicker({ list, slots, baseParams }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const names = useMemo(() => new Map(list.map((n) => [n.id, n.name])), [list]);
  const count = pickedCount(slots);
  const full = count >= COMPARE_MAX;

  const toggle = (id: number) => {
    setText("");
    setOpen(false);
    startTransition(() => router.push(compareUrl(toggleSlot(slots, id), baseParams), { scroll: false }));
  };

  // Names containing the typed text; ones that START with it first.
  const q = text.trim().toLowerCase();
  const suggestions = q === "" ? [] : list
    .filter((n) => !slots.includes(n.id) && n.name.toLowerCase().includes(q))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))
    .slice(0, MAX_SUGGESTIONS);

  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/40">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="font-semibold">Select up to {COMPARE_MAX} neighborhoods to compare</h2>
        <span className="text-sm font-medium tabular-nums" aria-live="polite">{count} of {COMPARE_MAX} selected</span>
      </div>
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
        {count === 0 ? "Click neighborhoods on the map below, or type a name here. Comparison tables appear once you select one."
          : full ? "To swap one out, click it again on the map or press its ×, then select another."
          : "Click more neighborhoods on the map, or type a name here. To remove one, click it again or press its ×."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {slots.map((id, i) => id === null ? null : (
          <span key={id} className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white py-1 pl-3 pr-1 text-sm dark:border-zinc-700 dark:bg-zinc-900">
            <span className="inline-block h-3 w-3 rounded-full" style={{ background: COMPARE_COLORS[i] }} aria-hidden />
            {names.get(id) ?? `#${id}`}
            <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${names.get(id)}`}
              className="rounded-full px-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100">×</button>
          </span>
        ))}

        <div className="relative">
          <input type="search" value={text} disabled={full}
            placeholder={full ? `Remove one to add another (max ${COMPARE_MAX})` : "Type a neighborhood name…"}
            onChange={(e) => { setText(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && suggestions[0]) { e.preventDefault(); toggle(suggestions[0].id); }
              if (e.key === "Escape") setOpen(false);
            }}
            role="combobox" aria-expanded={open && suggestions.length > 0} aria-controls={listId}
            aria-label="Add a neighborhood"
            className="w-72 rounded border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900" />
          {open && suggestions.length > 0 && (
            <ul id={listId} role="listbox"
              className="absolute z-20 mt-1 w-72 overflow-hidden rounded border border-zinc-200 bg-white text-sm shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
              {suggestions.map((n, i) => (
                <li key={n.id} role="option" aria-selected={i === 0}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => toggle(n.id)}
                    className={`block w-full px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 ${i === 0 ? "bg-zinc-50 dark:bg-zinc-800/60" : ""}`}>
                    {n.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {pending && <span className="text-xs text-zinc-400">loading…</span>}
      </div>
    </section>
  );
}
