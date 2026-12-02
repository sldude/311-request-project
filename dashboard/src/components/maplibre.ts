"use client";
// Shared MapLibre setup: street basemap from OpenFreeMap (free, no API key),
// worker script served from /vendor (see scripts/copy-maplibre-worker.mjs).
import { Map as MlMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

export const BASEMAP = "https://tiles.openfreemap.org/styles/positron";
// Baltimore City's bounding box [west, south, east, north].
export const BALTIMORE: [number, number, number, number] = [-76.712, 39.197, -76.529, 39.372];

export function createMap(container: HTMLElement, bounds = BALTIMORE): MlMap {
  const map = new MlMap({
    container,
    style: BASEMAP,
    bounds,
    fitBoundsOptions: { padding: 20 },
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  map.touchZoomRotate.disableRotation();
  return map;
}

type Geom = { type: string; coordinates: unknown };
export type NsaFeature = { type: "Feature"; id: number; properties: { nsa_id: number; name: string }; geometry: Geom };
export type NsaCollection = { type: "FeatureCollection"; features: NsaFeature[] };

let geojsonPromise: Promise<NsaCollection> | null = null;
/** Neighborhood outlines, downloaded once per page load. */
export function loadNsaGeojson(): Promise<NsaCollection> {
  geojsonPromise ??= fetch("/api/neighborhoods").then((r) => {
    if (!r.ok) throw new Error(`neighborhood outlines: HTTP ${r.status}`);
    return r.json();
  });
  return geojsonPromise;
}

/** Bounding box of a (Multi)Polygon, for zooming to one neighborhood. */
export function geomBounds(g: Geom): [number, number, number, number] {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as number[];
      w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  walk(g.coordinates);
  return [w, s, e, n];
}
