"use client";
// One neighborhood: its outline plus a dot per request, red = still open,
// green = closed. Click a dot for type, date and status.
import { useEffect, useRef } from "react";
import { Popup, type GeoJSONSource, type Map as MlMap } from "maplibre-gl";
import { createMap, geomBounds, loadNsaGeojson } from "@/components/maplibre";
import { escapeHtml } from "@/components/NsaChoropleth";
import type { PointsResult } from "@/lib/neighborhood-data";

const OPEN = "#dc2626";
const CLOSED = "#16a34a";

function toGeojson(p: PointsResult): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    // Open requests last, so they're drawn on top of closed ones.
    features: p.lon.map((lon, i) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [lon, p.lat[i]] },
      properties: { type: p.type[i], date: p.date[i], status: p.status[i], open: p.open[i] },
    })).sort((a, b) => Number(a.properties.open) - Number(b.properties.open)),
  };
}

export default function PointsMap({ nsaId, points }: { nsaId: number; points: PointsResult }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const latest = useRef(points);

  useEffect(() => {
    const m = createMap(el.current!);
    map.current = m;
    m.on("load", async () => {
      const fc = await loadNsaGeojson();
      const f = fc.features.find((x) => x.id === nsaId);
      if (f) {
        m.addSource("outline", { type: "geojson", data: f as unknown as GeoJSON.Feature });
        m.addLayer({ id: "outline", type: "line", source: "outline",
          paint: { "line-color": "#1d4ed8", "line-width": 2 } });
        m.fitBounds(geomBounds(f.geometry), { padding: 30, duration: 0 });
      }
      m.addSource("pts", { type: "geojson", data: toGeojson(latest.current) });
      m.addLayer({ id: "pts", type: "circle", source: "pts", paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 16, 6],
        "circle-color": ["case", ["get", "open"], OPEN, CLOSED],
        "circle-opacity": 0.7,
        "circle-stroke-color": "#ffffff", "circle-stroke-width": 0.5,
      } });
    });
    m.on("click", "pts", (e) => {
      const p = e.features?.[0]?.properties;
      if (p) new Popup().setLngLat(e.lngLat).setHTML(
        `${escapeHtml(p.type)}<br><span style="color:#71717a">${escapeHtml(p.date)}</span>` +
        `<br><span style="color:${p.open ? OPEN : CLOSED}">${escapeHtml(p.status || (p.open ? "Open" : "Closed"))}</span>`,
      ).addTo(m);
    });
    m.on("mouseenter", "pts", () => { m.getCanvas().style.cursor = "pointer"; });
    m.on("mouseleave", "pts", () => { m.getCanvas().style.cursor = ""; });
    return () => { m.remove(); map.current = null; };
  }, [nsaId]);

  // New type or period chosen: swap the dots.
  useEffect(() => {
    latest.current = points;
    (map.current?.getSource("pts") as GeoJSONSource | undefined)?.setData(toGeojson(points));
  }, [points]);

  const nOpen = points.open.filter(Boolean).length;
  return (
    <div className="relative">
      <div ref={el} className="h-[28rem] w-full overflow-hidden rounded" />
      <div className="absolute bottom-3 left-3 rounded bg-white/90 p-2 text-xs text-zinc-800 shadow">
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: OPEN }} />
          Open ({nOpen.toLocaleString("en-US")})
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: CLOSED }} />
          Closed ({(points.open.length - nOpen).toLocaleString("en-US")})
        </div>
      </div>
    </div>
  );
}
