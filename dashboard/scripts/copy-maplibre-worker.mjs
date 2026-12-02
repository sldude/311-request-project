// MapLibre draws maps with a background "web worker" script that the browser
// downloads separately. Copy it from node_modules into public/ so the app can
// serve it at /maplibre-gl-worker.mjs (run automatically before dev and build).
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.mjs");
console.log("copied maplibre-gl-worker.mjs → public/vendor/");
