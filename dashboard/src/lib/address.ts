// Cleans up search text the same way the pipeline builds requests.street_key
// (street_key_sql in pipeline/fill_locations.py), so "400 East 33rd Street"
// finds rows stored as "400 E 33RD ST". Keep WORD_MAP in sync with that file.

const WORD_MAP: Record<string, string> = {
  AVENUE: "AVE", AV: "AVE",
  STREET: "ST", STR: "ST",
  ROAD: "RD",
  DRIVE: "DR",
  LANE: "LN",
  COURT: "CT",
  BOULEVARD: "BLVD",
  PARKWAY: "PKWY",
  PLACE: "PL",
  TERRACE: "TER", TERR: "TER",
  HIGHWAY: "HWY",
  CIRCLE: "CIR",
  NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W",
};

/**
 * Address text → street_key form: part before the first comma, upper case,
 * punctuation removed (& kept), words shortened, spaces squeezed, and the two
 * streets of an intersection ("A & B") sorted like the pipeline does.
 * The result contains only A–Z, 0–9, spaces and &, so it is safe inside LIKE.
 */
export function normalizeAddress(text: string): string {
  let s = text.split(",")[0].toUpperCase().replace(/[^A-Z0-9& ]/g, " ");
  s = s.split(/\s+/).map((w) => WORD_MAP[w] ?? w).join(" ").trim();
  if (s.includes("&")) s = s.split("&").map((p) => p.trim()).filter(Boolean).sort().join(" & ");
  return s;
}

/**
 * A service request number in any common spelling → the stored form "YY-NNNNNNNN".
 * Accepts "26-01025521", "26-1025521", "2601025521". Returns null if it isn't one.
 */
export function parseRequestNumber(text: string): string | null {
  const m = text.trim().match(/^(\d{2})-?(\d{1,8})$/);
  if (!m) return null;
  if (!text.includes("-") && m[2].length !== 8) return null; // "123" is more likely a house number
  return `${m[1]}-${m[2].padStart(8, "0")}`;
}
