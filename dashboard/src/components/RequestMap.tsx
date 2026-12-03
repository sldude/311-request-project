"use client";
// Small map with one pin, for the single-request page.
import { useEffect, useRef } from "react";
import { Marker } from "maplibre-gl";
import { createMap } from "@/components/maplibre";

export default function RequestMap({ lat, lon, open }: { lat: number; lon: number; open: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = 0.004; // ~400 m around the pin
    const m = createMap(el.current!, [lon - d, lat - d, lon + d, lat + d]);
    new Marker({ color: open ? "#dc2626" : "#16a34a" }).setLngLat([lon, lat]).addTo(m);
    return () => m.remove();
  }, [lat, lon, open]);
  return <div ref={el} className="h-72 w-full overflow-hidden rounded" />;
}
