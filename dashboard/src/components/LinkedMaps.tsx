"use client";
// Two neighborhood maps side by side (Relationships page). Hovering a neighborhood on
// either map outlines it on both and shows both values in the strip below.
import { useCallback, useState } from "react";
import NsaChoropleth, { type Shade } from "@/components/NsaChoropleth";

export type MapSide = {
  title: string;
  controls: React.ReactNode; // the pill selector above the map (server-rendered)
  shades: Record<number, Shade>;
  legend: { color: string; label: string }[];
  legendTitle: string;
};

type Props = { left: MapSide; right: MapSide; names: Record<number, string>; linkSuffix: string };

export default function LinkedMaps({ left, right, names, linkSuffix }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const onHover = useCallback((id: number | null) => setHover(id), []);

  const side = (s: MapSide) => (
    <section className="flex flex-col rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <h2 className="mb-2 font-semibold">{s.title}</h2>
      <div className="mb-3 flex-1">{s.controls}</div> {/* flex-1 keeps the two maps level */}
      <NsaChoropleth shades={s.shades} legend={s.legend} legendTitle={s.legendTitle} linkSuffix={linkSuffix}
        highlight={hover} onHover={onHover} heightClass="h-[30rem]" />
    </section>
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {side(left)}
        {side(right)}
      </div>
      <div className="min-h-[3.5rem] rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950">
        {hover === null ? (
          <span className="text-zinc-500">Hover over a neighborhood on either map to compare it on both. Click to open its page.</span>
        ) : (
          <>
            <div className="font-semibold">{names[hover] ?? "Neighborhood"}</div>
            <div className="text-zinc-600 dark:text-zinc-400">
              {left.legendTitle}: {left.shades[hover]?.label ?? "not shown"}
              <span className="mx-2 text-zinc-300">|</span>
              {right.legendTitle}: {right.shades[hover]?.label ?? "not shown"}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
