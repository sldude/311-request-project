// Relationships map and neighborhood pages: American Community Survey measures (income, poverty, internet…) per
// neighborhood, from neighborhood_acs. Built by pipeline/acs_neighborhoods.py, which
// explains the method; each id below is a column there, with <id>_moe (90% margin of
// error) and <id>_ok (false = margin too large to rely on).
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import { fmtInt } from "@/lib/format";
import { CITY } from "@/lib/type-ranking-data";

// Not offered although loaded: unemployed, rent_burdened, overcrowded (mostly sampling noise).
export const ACS_MEASURES = [
  { id: "median_income", group: "Money", label: "Median household income", note: "Half of households have a higher income, half lower." },
  { id: "poverty", group: "Money", label: "% in poverty", note: "Residents with income below the federal poverty line." },
  { id: "snap", group: "Money", label: "% receiving SNAP", note: "Households that received SNAP (food stamps) in the past year." },
  { id: "home_value", group: "Housing", label: "Median home value", note: "Owner-occupied homes only, as estimated by their owners." },
  { id: "pre_1940", group: "Housing", label: "% homes built before 1940", note: "All homes, including vacant ones." },
  { id: "no_internet", group: "Access", label: "% without internet", note: "Households with no internet access at home." },
  { id: "no_vehicle", group: "Access", label: "% without a vehicle", note: "Households with no car, van or truck available." },
  { id: "limited_english", group: "Access", label: "% limited-English households",
    note: "Households where no one 14 or older speaks English very well. Small numbers: read only the highest areas as different." },
  { id: "bachelors", group: "People", label: "% with a bachelor's degree", note: "Adults 25 and older with a bachelor's degree or higher." },
  { id: "uninsured", group: "People", label: "% without health insurance", note: "Residents with no health insurance." },
] as const;
export type AcsId = (typeof ACS_MEASURES)[number]["id"];

export const isDollars = (id: AcsId) => id === "median_income" || id === "home_value";

/** moe null with a value = the open-ended top bracket: value 200000 means "$200,000 or more". */
export type AcsValue = { value: number | null; moe: number | null; ok: boolean };
export type AcsRow = AcsValue & { nsaId: number; year: number; population: number | null };

const fmtDollars = (x: number) => `$${fmtInt(Math.round(x / 1000) * 1000)}`;
const fmtPoints = (x: number) => (x * 100).toLocaleString("en-US", { maximumFractionDigits: x < 0.1 ? 1 : 0 });
export const fmtAcsNumber = (id: AcsId, x: number) => (isDollars(id) ? fmtDollars(x) : `${fmtPoints(x)}%`);
export const fmtAcsMargin = (id: AcsId, moe: number) => (isDollars(id) ? fmtDollars(moe) : `${fmtPoints(moe)} points`);
export const fmtAcs = (id: AcsId, v: AcsValue) =>
  v.value === null ? "—" : `${fmtAcsNumber(id, v.value)}${v.moe === null ? " or more" : ""}`;

/** One measure for every neighborhood (changes about once a year). `id` is from ACS_MEASURES, so safe as a column name. */
export async function getAcs(id: AcsId): Promise<AcsRow[]> {
  "use cache: remote";
  cacheLife("days");
  return query<AcsRow>(
    `SELECT a.nsa_id AS "nsaId", a.acs_year AS year, n.population::float8 AS population,
            a.${id} AS value, a.${id}_moe AS moe, a.${id}_ok AS ok
     FROM neighborhood_acs a JOIN neighborhoods n USING (nsa_id)`,
  );
}

export type NsaAcs = { year: number; nsa: Record<AcsId, AcsValue>; city: Record<AcsId, AcsValue> };

/** Every measure for one neighborhood and for Baltimore (nsa_id 0). */
export async function getNsaAcs(id: number): Promise<NsaAcs | undefined> {
  "use cache: remote";
  cacheLife("days");
  const cols = ACS_MEASURES.map((m) => `json_build_object('value', ${m.id}, 'moe', ${m.id}_moe, 'ok', ${m.id}_ok) AS ${m.id}`);
  const rows = await query<{ nsaId: number; year: number } & Record<AcsId, AcsValue>>(
    `SELECT nsa_id AS "nsaId", acs_year AS year, ${cols.join(", ")} FROM neighborhood_acs WHERE nsa_id IN ($1, $2)`, [id, CITY]);
  const nsa = rows.find((r) => r.nsaId === id), city = rows.find((r) => r.nsaId === CITY);
  return nsa && city ? { year: nsa.year, nsa, city } : undefined;
}
