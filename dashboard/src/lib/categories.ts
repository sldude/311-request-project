// Request categories from reference/sr_type_categories.csv (table sr_type_category).
export const CATEGORIES = [
  { id: "complaint", label: "Complaints", noun: "complaints" },
  { id: "service", label: "Service requests", noun: "service requests" },
  { id: "city_initiated", label: "City-initiated", noun: "city-initiated requests" },
  { id: "info", label: "Information calls", noun: "information calls" },
  { id: "admin", label: "Administrative", noun: "administrative requests" },
  { id: "all", label: "All requests", noun: "requests" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const DEFAULT_CATEGORY: CategoryId = "complaint";

/** Turn a ?category= URL value into a known category (anything else → default). */
export function parseCategory(v: string | string[] | undefined): CategoryId {
  const s = Array.isArray(v) ? v[0] : v;
  return CATEGORIES.some((c) => c.id === s) ? (s as CategoryId) : DEFAULT_CATEGORY;
}

export function categoryInfo(id: CategoryId) {
  return CATEGORIES.find((c) => c.id === id)!;
}
