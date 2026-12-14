// CDC/ATSDR Social Vulnerability Index per neighborhood, from neighborhood_svi
// (pipeline/load_svi.py explains how tract scores are averaged). 0 = least vulnerable, 1 = most,
// ranked against Maryland's census tracts. Maps, neighborhood pages and the Compare table show
// the overall score (svi) and the four themes behind it.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import { CITY } from "@/lib/type-ranking-data";

export const SVI_SCORES = [
  { id: "svi", label: "Overall", note: "All four themes combined." },
  { id: "svi_socioeconomic", label: "Socioeconomic status", note: "Poverty, unemployment, housing costs, no high school diploma, no health insurance." },
  { id: "svi_household", label: "Household characteristics", note: "Age 65+, age 17 and younger, disability, single parents, limited English." },
  { id: "svi_minority", label: "Racial & ethnic minority status", note: "Share of residents in a racial or ethnic minority group." },
  { id: "svi_housing_transport", label: "Housing type & transportation", note: "Large apartment buildings, mobile homes, crowding, no vehicle, group housing such as dorms." },
] as const;
export type SviId = (typeof SVI_SCORES)[number]["id"];

/** The scores as map choices (Relationships and Compare dropdowns). */
export const SVI_MEASURES = SVI_SCORES.map((s) => ({ id: s.id, note: s.note, label: s.id === "svi" ? "Overall vulnerability (SVI)" : `SVI: ${s.label}` }));

export const fmtSvi = (x: number | null) => (x === null ? "—" : x.toFixed(2));

export type SviRow = { nsaId: number; year: number; population: number | null; value: number | null };

/** One score for every neighborhood. `id` is from SVI_SCORES, so safe as a column name. */
export async function getSvi(id: SviId): Promise<SviRow[]> {
  "use cache: remote";
  cacheLife("days");
  return query<SviRow>(
    `SELECT s.nsa_id AS "nsaId", s.svi_year AS year, n.population::float8 AS population, s.${id} AS value
     FROM neighborhood_svi s JOIN neighborhoods n USING (nsa_id)`,
  );
}

type Scores = Record<SviId, number | null>;
export type NsaSvi = { year: number; nsa: Scores; city: Scores };

/** Overall and theme scores for one neighborhood and for Baltimore (nsa_id 0: the average home's tract). */
export async function getNsaSvi(id: number): Promise<NsaSvi | undefined> {
  "use cache: remote";
  cacheLife("days");
  const rows = await query<{ nsaId: number; year: number } & Scores>(
    `SELECT nsa_id AS "nsaId", svi_year AS year, ${SVI_SCORES.map((s) => s.id).join(", ")}
     FROM neighborhood_svi WHERE nsa_id IN ($1, $2)`, [id, CITY]);
  const nsa = rows.find((r) => r.nsaId === id), city = rows.find((r) => r.nsaId === CITY);
  return nsa && city ? { year: nsa.year, nsa, city } : undefined;
}
