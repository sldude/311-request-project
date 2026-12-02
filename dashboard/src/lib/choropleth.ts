// Turns neighborhood numbers into map colours + legend.
import { fmtChange, fmtInt } from "@/lib/format";

export const METRICS = [
  ["rate", "Per 1,000 residents"],
  ["count", "Total requests"],
  ["lq", "Share vs. city"],
  ["change", "Change vs. last year"],
  ["speed", "Close time vs. city"],
  ["open", "Open requests"],
  ["closed", "Closed requests"],
  ["population", "Residents"],
] as const;
export type MetricId = (typeof METRICS)[number][0];

/** "Share vs. city" only means something for a single request type. */
export const metricsFor = (hasType: boolean) => METRICS.filter(([m]) => hasType || m !== "lq");

export function parseMetric(v: string | string[] | undefined, hasType: boolean): MetricId {
  const s = Array.isArray(v) ? v[0] : v;
  return metricsFor(hasType).some(([m]) => m === s) ? (s as MetricId) : "rate";
}

const BLUES = ["#eff6ff", "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08306b"];
// Open = red, closed = green (same as the dots on the neighborhood maps).
const REDS = ["#fff5f0", "#fcbba1", "#fc9272", "#fb6a4a", "#ef3b2c", "#cb181d", "#67000d"];
const PURPLES = ["#fcfbfd", "#dadaeb", "#bcbddc", "#9e9ac8", "#807dba", "#6a51a3", "#3f007d"];
const GREENS = ["#f7fcf5", "#c7e9c0", "#a1d99b", "#74c476", "#41ab5d", "#238b45", "#00441b"];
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

/** Quantile breaks: each colour gets about the same number of neighborhoods. */
function quantileBreaks(values: number[], classes: number): number[] {
  const v = [...values].sort((a, b) => a - b);
  const breaks: number[] = [];
  for (let i = 1; i < classes; i++) {
    const b = nice(v[Math.floor((i * v.length) / classes)]);
    if (!breaks.includes(b)) breaks.push(b);
  }
  return breaks;
}

const classOf = (x: number, breaks: number[]) => breaks.filter((b) => x >= b).length;

export type Legend = { color: string; label: string }[];

/**
 * values: nsa_id → number (or null = not shown). Returns per-neighborhood colour
 * plus legend. `fmt` formats a value for the legend and hover text.
 */
export function shade(values: Map<number, number | null>, metric: MetricId,
  fmt: (x: number) => string): { colors: Map<number, string>; legend: Legend } {
  const valid = [...values.values()].filter((x): x is number => x !== null);
  const colors = new Map<number, string>();
  if (valid.length === 0) return { colors, legend: [] };

  // "speed" is (close-time ratio − 1): green = faster than the city, red = slower.
  const fixed = metric === "change" || metric === "speed" ? { breaks: CHANGE_BREAKS, palette: DIVERGING, show: fmtChange }
    : metric === "lq" ? { breaks: LQ_BREAKS, palette: LQ_COLORS, show: fmtLq } : null;
  const breaks = fixed?.breaks ?? quantileBreaks(valid, BLUES.length);
  // Sequential scales use the darkest colours when there are fewer breaks.
  const seq = metric === "open" ? REDS : metric === "closed" ? GREENS : metric === "population" ? PURPLES : BLUES;
  const palette = fixed?.palette ?? seq.slice(seq.length - breaks.length - 1);
  for (const [id, x] of values) if (x !== null) colors.set(id, palette[classOf(x, breaks)]);

  const show = fixed?.show ?? fmt;
  const legend = palette.map((color, i) => ({
    color,
    label: i === 0 ? `under ${show(breaks[0])}`
      : i === breaks.length ? `${show(breaks[i - 1])} or more`
      : `${show(breaks[i - 1])} to ${show(breaks[i])}`,
  }));
  return { colors, legend };
}

export const fmtRate = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 1 : 0 });
export { fmtInt };
