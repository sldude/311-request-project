// Compare page helpers shared by server and browser code (no database access here).
//
// The picked neighborhoods live in the URL as "slots": ?ids=106,,107 means slot 1 =
// 106, slot 2 = empty, slot 3 = 107. Each slot has a fixed colour, so removing one
// neighborhood never repaints the others; the next one added fills the empty slot.

export const COMPARE_MAX = 4;

// Categorical palette, slots 1–4 (blue, orange, aqua, yellow). Checked with the
// dataviz validator: colour-blind and normal-vision separation pass in light and
// dark mode. Baltimore is always the grey (dashed in charts).
export const COMPARE_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600"] as const;
export const CITY_COLOR = "#71717a";

export type Slots = (number | null)[];

/** ?ids= → slots (invalid entries and duplicates become empty; at most COMPARE_MAX). */
export function parseSlots(v: string | string[] | undefined): Slots {
  const s = (Array.isArray(v) ? v[0] : v) ?? "";
  const seen = new Set<number>();
  const slots = s.split(",").slice(0, COMPARE_MAX).map((x) => {
    const id = Number(x);
    if (x === "" || !Number.isInteger(id) || id <= 0 || id > 32767 || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  return trimSlots(slots);
}

/** Drop empty slots at the end. */
function trimSlots(slots: Slots): Slots {
  const out = [...slots];
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
}

/** Slots → the ?ids= value (undefined when nothing is picked). */
export function slotsParam(slots: Slots): string | undefined {
  const t = trimSlots(slots);
  return t.length ? t.map((x) => x ?? "").join(",") : undefined;
}

/** Remove the neighborhood if picked, otherwise add it to the first free slot (no-op when full). */
export function toggleSlot(slots: Slots, id: number): Slots {
  if (slots.includes(id)) return trimSlots(slots.map((x) => (x === id ? null : x)));
  const free = slots.indexOf(null);
  if (free >= 0) return slots.map((x, i) => (i === free ? id : x));
  return slots.length < COMPARE_MAX ? [...slots, id] : slots;
}

export const pickedCount = (slots: Slots) => slots.filter((x) => x !== null).length;
