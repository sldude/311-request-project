"use client";
// Compare page map: every neighborhood coloured by the chosen measure (server-computed
// shades), picked neighborhoods outlined in their slot colours. Clicking any
// neighborhood adds it to (or removes it from) the comparison.
import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import NsaChoropleth, { type Shade } from "@/components/NsaChoropleth";
import { compareUrl } from "@/components/ComparePicker";
import { COMPARE_COLORS, COMPARE_MAX, pickedCount, toggleSlot, type Slots } from "@/lib/compare";

const NO_DATA = "#d4d4d8"; // same grey NsaChoropleth uses for "not shown"

type Props = {
  list: { id: number; name: string }[];
  slots: Slots;
  baseParams: Record<string, string>;
  measure: { shades: Record<number, Shade>; legend: { color: string; label: string }[]; title: string };
  heightClass?: string;
};

export default function CompareMap({ list, slots, baseParams, measure, heightClass }: Props) {
  const router = useRouter();
  const full = pickedCount(slots) >= COMPARE_MAX;

  const { shades, outlines } = useMemo(() => {
    const shades: Record<number, Shade> = {};
    const outlines: Record<number, string> = {};
    slots.forEach((id, i) => { if (id !== null) outlines[id] = COMPARE_COLORS[i]; });
    for (const n of list) {
      const s = measure.shades[n.id];
      const action = outlines[n.id] ? "click to remove" : full ? `remove one to add another (max ${COMPARE_MAX})` : "click to add";
      shades[n.id] = { color: s?.color ?? NO_DATA, label: `${s?.label ?? "not shown"} · ${action}`, uncertain: s?.uncertain };
    }
    return { shades, outlines };
  }, [list, slots, full, measure.shades]);

  // Stable callback, so the map isn't repainted just because this component re-rendered.
  const onSelect = useCallback((id: number) => {
    const next = toggleSlot(slots, id);
    if (next !== slots) router.push(compareUrl(next, baseParams), { scroll: false });
  }, [slots, baseParams, router]);

  return (
    <NsaChoropleth shades={shades} legend={measure.legend} legendTitle={measure.title} linkSuffix=""
      outlines={outlines} heightClass={heightClass} onSelect={onSelect} />
  );
}
