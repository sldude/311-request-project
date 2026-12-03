// Close-time buckets, matching BUCKETS in pipeline/dashboard_setup.py (b_lt4h … b_gt3mo).
// Plain module (no server-only) so client charts can use the labels too.

/** Bucket edges in hours: bucket i covers [EDGES[i], EDGES[i + 1]). The last one is open-ended. */
export const BUCKET_EDGES = [0, 4, 24, 48, 168, 336, 672, 2160, Infinity];
export const BUCKET_LABELS = [
  "Under 4 hours", "4–24 hours", "1–2 days", "2–7 days", "1–2 weeks", "2–4 weeks", "1–3 months", "Over 3 months",
];
// Sequential, one hue: light = fast, dark = slow.
export const BUCKET_COLORS = [
  "#deebf7", "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08519c", "#08306b",
];

/** SQL: the 8 bucket sums as one int[] column named b (for mv_city_monthly / mv_close_monthly). */
export const BUCKET_ARRAY_SQL =
  "ARRAY[sum(b_lt4h)::int, sum(b_4_24h)::int, sum(b_1_2d)::int, sum(b_2_7d)::int, " +
  "sum(b_1_2w)::int, sum(b_2_4w)::int, sum(b_1_3mo)::int, sum(b_gt3mo)::int] AS b";

/** Number closed in under `hours` (must be a bucket edge: 24, 168, 672 …). */
export function within(b: number[], hours: number): number {
  const k = BUCKET_EDGES.indexOf(hours);
  return b.slice(0, k).reduce((s, x) => s + x, 0);
}

/**
 * Estimated median close time (hours) from bucket counts: find the bucket holding
 * the middle request and interpolate inside it (linearly in the first bucket,
 * geometrically in the others, whose widths grow roughly by multiples).
 * Returns Infinity when the median is in the open-ended "over 3 months" bucket,
 * null when there is nothing to measure.
 */
export function estimateMedian(b: number[]): number | null {
  const total = b.reduce((s, x) => s + x, 0);
  if (total === 0) return null;
  const half = total / 2;
  let cum = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] > 0 && cum + b[i] >= half) {
      const lo = BUCKET_EDGES[i], hi = BUCKET_EDGES[i + 1];
      if (hi === Infinity) return Infinity;
      const frac = (half - cum) / b[i];
      return i === 0 ? hi * frac : lo * Math.pow(hi / lo, frac);
    }
    cum += b[i];
  }
  return null;
}
