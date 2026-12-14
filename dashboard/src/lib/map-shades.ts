// Neighborhood map colouring shared by the Relationships and Compare pages: turns demographic
// shares or 311 outcomes into per-neighborhood colours + legend + hover text.
import "server-only";
import type { Shade } from "@/components/NsaChoropleth";
import { ACS_MEASURES, fmtAcs, fmtAcsMargin, fmtAcsNumber, type AcsId, type AcsRow } from "@/lib/acs-data";
import { shade, type Legend, type MetricId } from "@/lib/choropleth";
import {
  DEMOGRAPHICS, OUTCOMES, RACE_GROUPS, largestGroup, nsaOutcome, raceBreakdown, shown,
  type DemoId, type NsaDemo, type OutcomeId,
} from "@/lib/equity-data";
import { fmtChange, fmtHours, fmtInt } from "@/lib/format";
import { MIN_SPEED_TIMED_TYPE, type NsaMedian, type NsaYearRow } from "@/lib/neighborhood-data";
import { SVI_MEASURES, fmtSvi, type SviRow } from "@/lib/svi-data";
import { CITY } from "@/lib/type-ranking-data";

export type MapShades = { shades: Record<number, Shade>; legend: Legend };

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtRateNum = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 1 : 0 });

/** Who lives here: colours for one demographic (neighborhoods under MIN_POPULATION are left out). */
export function demographicShades(demo: DemoId, rows: NsaDemo[]): MapShades {
  const shades: Record<number, Shade> = {};
  const kept = rows.filter((r) => shown(r.population));

  if (demo === "race") {
    // Full colour = that group is a majority (50%+); light = largest group but under 50%.
    const used = new Set<string>();
    for (const r of kept) {
      const g = largestGroup(r);
      if (!g) continue;
      const majority = g.share >= 0.5;
      used.add(`${g.group.id}:${majority}`);
      shades[r.nsaId] = { color: majority ? g.group.color : g.group.tint, label: raceBreakdown(r) };
    }
    const legend = RACE_GROUPS.flatMap((g) => [
      ...(used.has(`${g.id}:true`) ? [{ color: g.color, label: `${g.label}, majority` }] : []),
      ...(used.has(`${g.id}:false`) ? [{ color: g.tint, label: `${g.label}, largest group (< 50%)` }] : []),
    ]);
    return { shades, legend };
  }

  const years = demo === "med_age";
  // One decimal under 10%, so small groups don't get "0% to 0%" in the legend.
  const fmt = (x: number) => (years ? `${x.toFixed(0)} yrs`
    : `${(x * 100).toLocaleString("en-US", { maximumFractionDigits: x < 0.1 ? 1 : 0 })}%`);
  const values = new Map(kept.map((r) => [r.nsaId, r[demo]]));
  const { colors, legend } = shade(values, "population", fmt, true);
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) shades[id] = { color: colors.get(id)!, label: fmt(x), value: x };
  }
  return { shades, legend };
}

/** An ACS measure, with its margin of error on hover. Large margins are marked uncertain (striped on the map). */
export function acsShades(id: AcsId, rows: AcsRow[]): MapShades {
  const label = (r: AcsRow) =>
    `${fmtAcs(id, r)}${r.moe === null ? "" : ` ± ${fmtAcsMargin(id, r.moe)}`}${r.ok ? "" : " (uncertain)"}`;
  const values = new Map(rows.map((r) => [r.nsaId, shown(r.population) ? r.value : null]));
  const { colors, legend } = shade(values, "population", (x) => fmtAcsNumber(id, x), true);
  const shades: Record<number, Shade> = {};
  for (const r of rows) {
    const x = values.get(r.nsaId) ?? null;
    if (x !== null && colors.has(r.nsaId)) {
      shades[r.nsaId] = { color: colors.get(r.nsaId)!, label: label(r), uncertain: !r.ok, value: x };
    }
  }
  return { shades, legend };
}

/** A Social Vulnerability Index score (overall or one theme), 0 (least vulnerable) to 1 (most). */
export function sviShades(rows: SviRow[]): MapShades {
  const values = new Map(rows.map((r) => [r.nsaId, shown(r.population) ? r.value : null]));
  const { colors, legend } = shade(values, "population", fmtSvi, true);
  const shades: Record<number, Shade> = {};
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) {
      shades[id] = { color: colors.get(id)!, label: `${fmtSvi(x)}, higher than about ${pct(x)} of Maryland census tracts`, value: x };
    }
  }
  return { shades, legend };
}

// Outcome → colour scheme (same scales as the Neighborhoods map).
const OUTCOME_SCALE: Record<OutcomeId, MetricId> = { rate: "rate", speed: "speed", week: "closed", open: "open" };

export const fmtOutcome = (o: OutcomeId, x: number) =>
  o === "rate" ? `${fmtRateNum(x)} per 1,000 residents`
    : o === "speed" ? (x >= 0 ? `${pct(x)} slower than city` : `${pct(-x)} faster than city`)
    : pct(x);

/** A 311 outcome for one year (rows from getNsaYearSummary). */
export function outcomeShades(outcome: OutcomeId, rows: NsaYearRow[], oneType: boolean): MapShades {
  const values = new Map(rows.map((r) => [r.nsaId, nsaOutcome(r, outcome, oneType)]));
  const { colors, legend } = shade(values, OUTCOME_SCALE[outcome], (x) => (outcome === "rate" ? fmtRateNum(x) : pct(x)));
  const shades: Record<number, Shade> = {};
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) shades[id] = { color: colors.get(id)!, label: fmtOutcome(outcome, x), value: x };
  }
  return { shades, legend };
}

/** Median close time of one request type (medians from getNsaMedians; rows supply the population). */
export function medianShades(medians: NsaMedian[], rows: NsaYearRow[]): MapShades {
  const by = new Map(medians.map((m) => [m.nsaId, m]));
  const city = by.get(CITY);
  const values = new Map(rows.map((r) => {
    const m = by.get(r.nsaId);
    return [r.nsaId, m && shown(r.population) && m.timed >= MIN_SPEED_TIMED_TYPE ? m.medianHrs : null] as const;
  }));
  const { colors, legend } = shade(values, "median", fmtHours);
  const shades: Record<number, Shade> = {};
  for (const [id, x] of values) {
    if (x === null || !colors.has(id)) continue;
    shades[id] = { color: colors.get(id)!, label: `${fmtHours(x)}${city ? ` (citywide ${fmtHours(city.medianHrs)})` : ""}`, value: x };
  }
  return { shades, legend };
}

/** Change in requests: `changes` = nsa_id → (this ÷ previous − 1), null when too few to compare. */
export function changeShades(changes: Map<number, number | null>, vsLabel: string): MapShades {
  const { colors, legend } = shade(changes, "change", fmtChange);
  const shades: Record<number, Shade> = {};
  for (const [id, x] of changes) {
    if (x !== null && colors.has(id)) shades[id] = { color: colors.get(id)!, label: `${fmtChange(x)} vs. ${vsLabel}` };
  }
  return { shades, legend };
}

/** Residents per neighborhood. */
export function populationShades(rows: { nsaId: number; population: number | null }[]): MapShades {
  const values = new Map(rows.map((r) => [r.nsaId, r.population]));
  const { colors, legend } = shade(values, "population", fmtInt);
  const shades: Record<number, Shade> = {};
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) shades[id] = { color: colors.get(id)!, label: `${fmtInt(x)} residents` };
  }
  return { shades, legend };
}

// --- Compare page map measures ------------------------------------------------------

export const MAP_MEASURES = [
  ...OUTCOMES.map((o) => ({ id: o.id, label: o.label, group: "311 requests" })),
  { id: "change", label: "Change vs. previous year", group: "311 requests" },
  ...DEMOGRAPHICS.map((d) => ({ id: d.id, label: d.label, group: "Who lives here" })),
  { id: "population", label: "Residents", group: "Who lives here" },
  ...ACS_MEASURES.map((m) => ({ id: m.id, label: m.label, group: "Census survey (ACS)" })),
  ...SVI_MEASURES.map((m) => ({ id: m.id, label: m.label, group: "Vulnerability index (CDC)" })),
] as const;
export type MapMeasureId = (typeof MAP_MEASURES)[number]["id"];

export function parseMapMeasure(v: string | string[] | undefined): MapMeasureId {
  const s = Array.isArray(v) ? v[0] : v;
  return MAP_MEASURES.find((m) => m.id === s)?.id ?? "rate";
}

export const isOutcome = (m: MapMeasureId): m is OutcomeId => OUTCOMES.some((o) => o.id === m);
export const isDemographic = (m: MapMeasureId): m is DemoId => DEMOGRAPHICS.some((d) => d.id === m);
