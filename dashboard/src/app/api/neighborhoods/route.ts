// GET /api/neighborhoods → the 279 neighborhood outlines as GeoJSON for the maps.
// Fetched by the browser once and cached there for a day.
import { getNsaGeojson } from "@/lib/neighborhood-data";

export async function GET() {
  return Response.json(await getNsaGeojson(), {
    headers: { "Cache-Control": "public, max-age=86400" },
  });
}
