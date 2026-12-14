"use client";
// Citywide map: each neighborhood filled with the colour the server chose for it.
// Hover shows the name and value; click opens the neighborhood's page.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Popup, type FilterSpecification, type GeoJSONSource, type Map as MlMap } from "maplibre-gl";
import { createMap, loadNsaGeojson } from "@/components/maplibre";

// uncertain = striped; value = the number behind the colour (Relationships scatter plot)
export type Shade = { color: string; label: string; uncertain?: boolean; value?: number };
type Props = {
  shades: Record<number, Shade>; // nsa_id → fill colour + hover text
  legend: { color: string; label: string }[];
  legendTitle: string;
  linkSuffix: string; // e.g. "?category=all", appended to /neighborhoods/<id>
  // Optional linking between maps (Relationships page): outline this neighborhood, and
  // report which neighborhood the mouse is over (null when it leaves).
  highlight?: number | null;
  onHover?: (id: number | null) => void;
  heightClass?: string; // default "h-[34rem]"
  // Compare page: clicking calls this instead of opening the neighborhood page,
  // and the "not shown" legend entry is left out (every neighborhood is coloured).
  onSelect?: (id: number) => void;
  hideNoData?: boolean;
  outlines?: Record<number, string>; // nsa_id → colour of a thick border (Compare page's picked neighborhoods)
};

const NO_DATA = "#d4d4d8";

/**
 * Diagonal stripes (8×8 px tile) drawn over uncertain values; a lighter fill would read as a
 * lower value. White with a dark edge, so they show on both the darkest and the palest colours.
 */
function stripes() {
  const size = 8, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = (x + y) % size;
      if (d < 3) data.set(d < 2 ? [255, 255, 255, 255] : [82, 82, 91, 255], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}
const STRIPES_CSS = "repeating-linear-gradient(135deg, #fff 0 2px, #52525b 2px 3px, #bcbddc 3px 6px)"; // legend swatch

const hlFilter = (id: number | null | undefined): FilterSpecification => ["==", ["get", "nsa_id"], id ?? -1];

export default function NsaChoropleth({ shades, legend, legendTitle, linkSuffix, highlight, onHover, heightClass,
  onSelect, hideNoData, outlines }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const latest = useRef({ shades, linkSuffix, highlight, onHover, onSelect, outlines });
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  // Paint (or repaint) the neighborhoods with the current colours.
  const paint = async () => {
    const m = map.current;
    if (!m) return;
    const fc = await loadNsaGeojson();
    const data = {
      ...fc,
      features: fc.features.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          color: latest.current.shades[f.id]?.color ?? NO_DATA,
          label: latest.current.shades[f.id]?.label ?? "no data",
          uncertain: latest.current.shades[f.id]?.uncertain ?? false,
          outline: latest.current.outlines?.[f.id] ?? "",
        },
      })),
    };
    const src = m.getSource("nsa") as GeoJSONSource | undefined;
    if (src) { src.setData(data as GeoJSON.FeatureCollection); return; }
    m.addSource("nsa", { type: "geojson", data: data as GeoJSON.FeatureCollection });
    m.addLayer({ id: "nsa-fill", type: "fill", source: "nsa",
      paint: { "fill-color": ["get", "color"], "fill-opacity": 0.75 } });
    if (!m.hasImage("stripes")) m.addImage("stripes", stripes());
    m.addLayer({ id: "nsa-uncertain", type: "fill", source: "nsa", filter: ["==", ["get", "uncertain"], true],
      paint: { "fill-pattern": "stripes", "fill-opacity": 0.75 } });
    m.addLayer({ id: "nsa-line", type: "line", source: "nsa",
      paint: { "line-color": "#ffffff", "line-width": 0.6 } });
    m.addLayer({ id: "nsa-hl", type: "line", source: "nsa", filter: hlFilter(latest.current.highlight),
      paint: { "line-color": "#18181b", "line-width": 2.5 } });
    // Coloured outlines (Compare page): a white casing under the coloured line keeps
    // it readable against any fill colour.
    const hasOutline: FilterSpecification = ["!=", ["get", "outline"], ""];
    m.addLayer({ id: "nsa-outline-casing", type: "line", source: "nsa", filter: hasOutline,
      paint: { "line-color": "#ffffff", "line-width": 6 } });
    m.addLayer({ id: "nsa-outline", type: "line", source: "nsa", filter: hasOutline,
      paint: { "line-color": ["get", "outline"], "line-width": 3.5 } });
  };

  useEffect(() => {
    const m = createMap(el.current!);
    map.current = m;
    const popup = new Popup({ closeButton: false, closeOnClick: false });
    m.on("load", () => { paint().catch((e) => setError(String(e))); });
    m.on("mousemove", "nsa-fill", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      m.getCanvas().style.cursor = "pointer";
      latest.current.onHover?.(Number(f.properties.nsa_id));
      popup.setLngLat(e.lngLat)
        .setHTML(`<strong>${escapeHtml(f.properties.name)}</strong><br>${escapeHtml(f.properties.label)}`)
        .addTo(m);
    });
    m.on("mouseleave", "nsa-fill", () => {
      m.getCanvas().style.cursor = ""; popup.remove(); latest.current.onHover?.(null);
    });
    m.on("click", "nsa-fill", (e) => {
      const id = e.features?.[0]?.properties.nsa_id;
      if (!id) return;
      if (latest.current.onSelect) latest.current.onSelect(Number(id));
      else router.push(`/neighborhoods/${id}${latest.current.linkSuffix}`);
    });
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create the map once
  }, []);

  // New metric or category: recolour without rebuilding the map.
  useEffect(() => {
    latest.current = { ...latest.current, shades, linkSuffix, onSelect, outlines };
    if (map.current?.getSource("nsa")) paint().catch((e) => setError(String(e)));
  }, [shades, linkSuffix, onSelect, outlines]);

  // Linked highlight: just move the outline filter.
  useEffect(() => {
    latest.current.highlight = highlight;
    latest.current.onHover = onHover;
    if (map.current?.getLayer("nsa-hl")) map.current.setFilter("nsa-hl", hlFilter(highlight));
  }, [highlight, onHover]);

  return (
    <div className="relative">
      <div ref={el} className={`${heightClass ?? "h-[34rem]"} w-full overflow-hidden rounded`} />
      <div className="absolute bottom-3 left-3 rounded bg-white/90 p-2 text-xs text-zinc-800 shadow">
        <div className="mb-1 font-semibold">{legendTitle}</div>
        {legend.map((l) => (
          <div key={l.label} className="flex items-center gap-2">
            <span className="inline-block h-3 w-4 rounded-sm border border-zinc-300" style={{ background: l.color }} />{l.label}
          </div>
        ))}
        {Object.values(shades).some((s) => s.uncertain) && (
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-4 rounded-sm border border-zinc-300" style={{ background: STRIPES_CSS }} />striped: uncertain
          </div>
        )}
        {!hideNoData && (
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-4 rounded-sm border border-zinc-300" style={{ background: NO_DATA }} />not shown
          </div>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600">Map error: {error}</p>}
    </div>
  );
}

export function escapeHtml(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
