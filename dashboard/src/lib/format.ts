export const fmtInt = (n: number) => n.toLocaleString("en-US");

export const fmtPct = (x: number, digits = 0) =>
  `${(x * 100).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;

/** Signed change, e.g. +22.4% / −3.1%. */
export const fmtChange = (x: number) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;

/** "2026-12-01" → "Dec 1, 2026" (parsed at noon so no timezone can shift the day). */
export const fmtDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
