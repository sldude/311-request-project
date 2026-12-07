// Turns neighborhood numbers into map colours + legend.
import { fmtChange, fmtHours, fmtInt } from "@/lib/format";

export const METRICS = [
  ["rate", "Per 1,000 residents"],
  ["count", "Total requests"],
  ["lq", "Share vs. city"],
  ["change", "Change vs. last year"],
  ["speed", "Close time vs. city"],
  ["median", "Median close time"],
  ["open", "Open requests"],
  ["closed", "Closed requests"],
  ["population", "Residents"],
] as const;
export type MetricId = (typeof METRICS)[number][0];

/**
 * Measures that need a single request type: "Share vs. city" has no meaning without one, and a
 * median over all types would mostly show which neighborhoods have more of the slow types.
 */
const ONE_TYPE_ONLY: readonly string[] = ["lq", "median"];
export const metricsFor = (hasType: boolean) => METRICS.filter(([m]) => hasType || !ONE_TYPE_ONLY.includes(m));

export function parseMetric(v: string | string[] | undefined, hasType: boolean): MetricId {
  const s = Array.isArray(v) ? v[0] : v;
  return metricsFor(hasType).some(([m]) => m === s) ? (s as MetricId) : "rate";
}

const BLUES = ["#eff6ff", "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08306b"];
// Open = red, closed = green (same as the dots on the neighborhood maps).
const REDS = ["#fff5f0", "#fcbba1", "#fc9272", "#fb6a4a", "#ef3b2c", "#cb181d", "#67000d"];
const PURPLES = ["#fcfbfd", "#dadaeb", "#bcbddc", "#9e9ac8", "#807dba", "#6a51a3", "#3f007d"];
const GREENS = ["#f7fcf5", "#c7e9c0", "#a1d99b", "#74c476", "#41ab5d", "#238b45", "#00441b"];
// Close time: darker = longer.
const ORANGES = ["#fff5eb", "#fdd0a2", "#fdae6b", "#fd8d3c", "#f16913", "#d94801", "#7f2704"];
// Green = fewer requests than last year, red = more.
const DIVERGING = ["#1a9850", "#91cf60", "#d9ef8b", "#ffffbf", "#fee08b", "#fc8d59", "#d73027"];
const CHANGE_BREAKS = [-0.3, -0.15, -0.05, 0.05, 0.15, 0.3];
// Location quotient: 1.0 = same share as citywide. Blue = less common here, red = more.
const LQ_COLORS = ["#2166ac", "#67a9cf", "#d1e5f0", "#f7f7f7", "#fddbc7", "#ef8a62", "#b2182b"];
const LQ_BREAKS = [0.33, 0.5, 0.8, 1.25, 2, 3];
export const fmtLq = (x: number) => `${x.toLocaleString("en-US", { maximumFractionDigits: x < 1 ? 2 : 1 })}×`;

/** Round to 2 significant figures so legend breaks read nicely (1,234 → 1,200). */
function nice(x: number): number {
  if (x <= 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(x / p) * p;
}

/** Same for hours, rounded in the unit fmtHours shows (330 h → 14 days), so labels match the colours. */
function niceHours(h: number): number {
  const unit = h < 1 ? 1 / 60 : h < 48 ? 1 : h < 24 * 90 ? 24 : 24 * 30.44;
  return (h < 1 ? Math.round(h / unit) : nice(h / unit)) * unit;
}

/** Quantile breaks: each colour gets about the same number of neighborhoods. */
function quantileBreaks(values: number[], classes: number, round = nice): number[] {
  const v = [...values].sort((a, b) => a - b);
  const breaks: number[] = [];
  for (let i = 1; i < classes; i++) {
    const b = round(v[Math.floor((i * v.length) / classes)]);
    if (!breaks.includes(b)) breaks.push(b);
  }
  return breaks;
}

/**
 * Breaks for median close times. Skips breaks nothing falls below ("under 0 min", for types closed
 * instantly). If that leaves none, splits off the neighborhoods that differ from the fastest;
 * empty = all the same.
 */
function hourBreaks(values: number[], classes: number): number[] {
  const min = Math.min(...values);
  const breaks = quantileBreaks(values, classes, niceHours).filter((b) => b > min);
  if (breaks.length > 0) return breaks;
  const slower = values.filter((x) => fmtHours(x) !== fmtHours(min));
  return slower.length > 0 ? [niceHours(Math.min(...slower))] : [];
}

const classOf = (x: number, breaks: number[]) => breaks.filter((b) => x >= b).length;

export type Legend = { color: string; label: string }[];

/**
 * values: nsa_id → number (or null = not shown). Returns per-neighborhood colour
 * plus legend. `fmt` formats a value for the legend and hover text. `skipEmpty` leaves out
 * a lowest class nothing falls in ("under 0%", when many neighborhoods are exactly 0).
 */
export function shade(values: Map<number, number | null>, metric: MetricId,
  fmt: (x: number) => string, skipEmpty = false): { colors: Map<number, string>; legend: Legend } {
  const valid = [...values.values()].filter((x): x is number => x !== null);
  const colors = new Map<number, string>();
  if (valid.length === 0) return { colors, legend: [] };

  // "speed" is (close-time ratio − 1): green = faster than the city, red = slower.
  const fixed = metric === "change" || metric === "speed" ? { breaks: CHANGE_BREAKS, palette: DIVERGING, show: fmtChange }
    : metric === "lq" ? { breaks: LQ_BREAKS, palette: LQ_COLORS, show: fmtLq } : null;
  const breaks = (fixed?.breaks ?? (metric === "median" ? hourBreaks(valid, BLUES.length) : quantileBreaks(valid, BLUES.length)))
    .filter((b) => !skipEmpty || b > Math.min(...valid));
  // Sequential scales use the darkest colours when there are fewer breaks.
  const seq = metric === "open" ? REDS : metric === "closed" ? GREENS : metric === "population" ? PURPLES
    : metric === "median" ? ORANGES : BLUES;
  const palette = fixed?.palette ?? (breaks.length === 0 ? [seq[1]] : seq.slice(seq.length - breaks.length - 1));
  for (const [id, x] of values) if (x !== null) colors.set(id, palette[classOf(x, breaks)]);

  const show = fixed?.show ?? (metric === "median" ? fmtHours : fmt);
  const legend = palette.map((color, i) => ({
    color,
    label: breaks.length === 0 ? show(valid[0]) // every neighborhood the same
      : i === 0 ? `under ${show(breaks[0])}`
      : i === breaks.length ? `${show(breaks[i - 1])} or more`
      : `${show(breaks[i - 1])} to ${show(breaks[i])}`,
  }));
  return { colors, legend };
}

export const fmtRate = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 1 : 0 });
export { fmtInt };
