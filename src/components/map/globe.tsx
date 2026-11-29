"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import greatCircle from "@turf/great-circle";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import {
  addProtocol,
  AttributionControl,
  Map as MapLibre,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { angularDistance, applyStyle, flyToIncident, globeCircle, tryStyle, useMapInstance } from "@/components/map/map-instance";
import { soundEngine } from "@/lib/audio/sound-engine";
import { STATUS_COLOR } from "@/lib/format";
import { buildSolarTerminatorGeoJson } from "@/lib/solar";
import type { BotnetC2Node, Incident, Outage } from "@/lib/types";
import { useSituation } from "@/stores/situation";
import submarineCables from "@/data/geo/submarine-cables.json";
import worldBoundaries from "@/data/geo/world-boundaries.json";

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

interface GlobeProps {
  incidents: Incident[];
  outages: Outage[];
  botnetC2s?: BotnetC2Node[];
  countryCounts: Record<string, number>;
  /** Screen space covered by panels, so the globe centres in what is left. */
  padding: { left: number; right: number; bottom: number; top: number };
  onHover?: (incident: Incident | null, point: { x: number; y: number } | null) => void;
  /** A click landed on several overlapping pins: offer them as a list rather than guessing. */
  onCluster?: (incidents: Incident[], point: { x: number; y: number; lng: number; lat: number }) => void;
}

/**
 * Pins within reach of the pointer, nearest first. The drawn dots are a few pixels wide, so the hit area
 * is a generous circle around the pointer instead: larger on touch screens, where a finger is the cursor.
 * Distances come from projecting the incidents directly: on the globe, map box queries drop some
 * features that are plainly under the pointer, which made stacked pins impossible to tell apart.
 */
function pinsNear(map: MapLibre, incidents: Incident[], point: { x: number; y: number }, radius: number): { id: string; distance: number }[] {
  const center = map.getCenter();
  const hits: { id: string; distance: number }[] = [];
  for (const incident of incidents) {
    // Only the hemisphere facing the camera is drawn; a pin behind the limb projects onto the front.
    if (angularDistance(center.lng, center.lat, incident.lon, incident.lat) > 88) continue;
    const at = map.project([incident.lon, incident.lat]);
    const distance = Math.hypot(at.x - point.x, at.y - point.y);
    if (distance <= radius) hits.push({ id: incident.id, distance });
  }
  return hits.sort((a, b) => a.distance - b.distance);
}

function initialCenter(): [number, number] {
  // Face the visitor's side of the planet without asking for location: timezone offset -> longitude.
  const offsetHours = -new Date().getTimezoneOffset() / 60;
  const lon = Math.max(-150, Math.min(150, offsetHours * 15));
  return [lon, 24];
}

/** Circle radius by zoom and severity, optionally scaled by an expression (used for the arrival animation). */
function radiusExpr(base: number, scale: unknown = 1): number {
  const sev = ["+", 0.8, ["*", 0.35, ["get", "severity"]]];
  return ["interpolate", ["linear"], ["zoom"], 1, ["*", base, sev, scale], 6, ["*", base * 2.2, sev, scale]] as unknown as number;
}

const SIZED_LAYERS: [string, number][] = [
  ["incident-halo", 5.5],
  ["incident-core", 2.1],
];

function incidentFeatures(incidents: Incident[], now: number): FeatureCollection<Point> {
  // rank orders the arrival animation: oldest first, so the newest land last.
  const order = new Map([...incidents].sort((a, b) => a.date.localeCompare(b.date)).map((incident, index) => [incident.id, index]));
  const count = Math.max(1, incidents.length - 1);
  return {
    type: "FeatureCollection",
    features: incidents.map((incident) => ({
      type: "Feature",
      id: incident.id,
      geometry: { type: "Point", coordinates: [incident.lon, incident.lat] },
      properties: {
        id: incident.id,
        victim: incident.victim,
        status: incident.status,
        severity: incident.severity,
        color: STATUS_COLOR[incident.status],
        hollow: incident.status === "claimed" ? 1 : 0,
        fresh: now - Date.parse(incident.date) < 36 * 3600_000 ? 1 : 0,
        rank: Number(((order.get(incident.id) ?? 0) / count).toFixed(4)),
      },
    })),
  };
}

function arcFeatures(selected: Incident | undefined, incidents: Incident[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];

  if (selected) {
    const related = incidents.filter(
      (other) =>
        other.id !== selected.id &&
        ((selected.actor && other.actor && other.actor.toLowerCase() === selected.actor.toLowerCase()) ||
          (selected.cves.length > 0 && other.cves.some((cve) => selected.cves.includes(cve)))),
    );
    for (const other of related.slice(0, 40)) {
      try {
        const line = greatCircle([selected.lon, selected.lat], [other.lon, other.lat], { npoints: 64 });
        if (line.geometry.type === "LineString") features.push({ ...line, properties: { id: other.id } } as Feature<LineString>);
      } catch {
        // Antipodal points have no unique great circle; skip them.
      }
    }
    return { type: "FeatureCollection", features };
  }

  // When no incident is selected, render global campaign correlation corridors for active multi-victim actors
  const actorGroups = new Map<string, Incident[]>();
  for (const inc of incidents) {
    if (inc.actor && inc.actor.trim().length > 1) {
      const key = inc.actor.toLowerCase();
      const list = actorGroups.get(key) ?? [];
      list.push(inc);
      actorGroups.set(key, list);
    }
  }

  for (const [, group] of actorGroups) {
    if (group.length >= 2 && features.length < 28) {
      for (let i = 0; i < group.length - 1 && features.length < 28; i++) {
        const a = group[i];
        const b = group[i + 1];
        if (a.lon === b.lon && a.lat === b.lat) continue;
        try {
          const line = greatCircle([a.lon, a.lat], [b.lon, b.lat], { npoints: 48 });
          if (line.geometry.type === "LineString") {
            features.push({ ...line, properties: { id: `${a.id}-${b.id}` } } as Feature<LineString>);
          }
        } catch {
          // Skip antipodal or calculation exceptions
        }
      }
    }
  }

  return { type: "FeatureCollection", features };
}

function outageFeatures(outages: Outage[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: outages.map((outage) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [outage.lon, outage.lat] },
      properties: { id: outage.id, country: outage.country ?? "", title: outage.title },
    })),
  };
}

function botnetFeatures(nodes: BotnetC2Node[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: nodes
      .filter((node) => node.country !== "XX" && (node.lat !== 0 || node.lon !== 0))
      .map((node) => ({
        type: "Feature",
        id: node.id,
        geometry: { type: "Point", coordinates: [node.lon, node.lat] },
        properties: {
          id: node.id,
          ip: node.ip,
          port: node.port,
          framework: node.framework,
          label: `C2: ${node.framework.split(" ")[0]} (${node.ip})`,
          asn: node.asn ?? "",
          country: node.country,
          city: node.city ?? "",
          status: node.status,
        },
      })),
  };
}

function graticuleFeatures(): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];
  for (let lat = -75; lat <= 75; lat += 15) {
    const coords: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 5) coords.push([lon, lat]);
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { type: "parallel", lat },
    });
  }
  for (let lon = -180; lon < 180; lon += 15) {
    const coords: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 5) coords.push([lon, lat]);
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { type: "meridian", lon },
    });
  }
  return { type: "FeatureCollection", features };
}

let blackMarbleRegistered = false;

/**
 * Registers `blackmarble://{z}/{y}/{x}` so NASA VIIRS Black Marble tiles render with dark pixels
 * keyed out via alpha channel, matching luminous city clusters over monochrome shaded relief.
 */
function ensureMapRuntime(): void {
  if (blackMarbleRegistered) return;
  blackMarbleRegistered = true;
  setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
  addProtocol("blackmarble", async (params, abortController) => {
    const tilePath = params.url.slice("blackmarble://".length);
    const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${tilePath}.png`;
    const response = await fetch(url, { signal: abortController.signal });
    if (!response.ok) throw new Error(`NASA Black Marble HTTP ${response.status}`);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) {
      bitmap.close();
      throw new Error("2D canvas context unavailable for Black Marble tile decode");
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const image = ctx.getImageData(0, 0, width, height);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const luma = (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
      let alpha = 0;
      if (luma > 0.1) {
        if (luma < 0.3) alpha = ((luma - 0.1) / 0.2) * 0.35;
        else if (luma < 0.6) alpha = 0.35 + ((luma - 0.3) / 0.3) * 0.25;
        else alpha = 0.6 + ((luma - 0.6) / 0.4) * 0.2;
      }
      pixels[i] = 245;
      pixels[i + 1] = 245;
      pixels[i + 2] = 248;
      pixels[i + 3] = Math.round(alpha * 255);
    }
    ctx.putImageData(image, 0, 0);
    return { data: await createImageBitmap(canvas) };
  });
}

// Fade globe relief rasters smoothly into detailed vector streets at city zoom.
const GLOBE_RASTER_OPACITY: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 0, 0.98, 5.8, 0.92, 7.6, 0];
const PLACE_NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
const LABEL_HALO = "rgba(7,8,10,0.9)";

function createBaseStyle(): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sky: {
      "sky-color": "#050505",
      "horizon-color": "#1d2028",
      "fog-color": "#090a0d",
      "sky-horizon-blend": 0.42,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.55, 5, 0.35, 8, 0],
    },
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      openmaptiles: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution: "Map: © OpenFreeMap © OpenMapTiles © OpenStreetMap contributors",
      },
      relief: {
        type: "raster",
        tiles: [
          "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
        ],
        tileSize: 256,
        maxzoom: 8,
        attribution: "Imagery: NASA Blue Marble, Black Marble",
      },
      "night-lights": {
        type: "raster",
        tiles: ["blackmarble://{z}/{y}/{x}"],
        tileSize: 256,
        maxzoom: 8,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#16171a" } },
      {
        id: "relief",
        type: "raster",
        source: "relief",
        paint: {
          "raster-opacity": GLOBE_RASTER_OPACITY,
          "raster-brightness-min": 0.03,
          "raster-brightness-max": 0.52,
          "raster-saturation": -1,
          "raster-contrast": 0.12,
        },
      },
      {
        id: "water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        filter: ["all", ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false], ["!=", ["get", "brunnel"], "tunnel"]],
        paint: {
          "fill-antialias": false,
          "fill-color": "#08090c",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.42, 5.8, 0.58, 7.6, 0.98],
        },
      },
      {
        id: "landuse-park",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        minzoom: 6,
        filter: ["in", ["get", "class"], ["literal", ["park", "cemetery", "pitch"]]],
        paint: { "fill-color": "#151619", "fill-opacity": 0.65 },
      },
      {
        id: "transportation-roads",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 7,
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#282b33",
          "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.5, 12, 1.8],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.35, 10, 0.85],
        },
      },
      {
        id: "building-footprints",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 12,
        paint: { "fill-color": "#1f2128", "fill-opacity": 0.72 },
      },
      {
        id: "night-lights",
        type: "raster",
        source: "night-lights",
        paint: { "raster-opacity": GLOBE_RASTER_OPACITY },
      },
      {
        id: "boundary-state",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        minzoom: 3.2,
        filter: ["==", ["get", "admin_level"], 4],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#2d3038",
          "line-dasharray": [2, 2],
          "line-width": ["interpolate", ["linear"], ["zoom"], 3.2, 0.5, 8, 1.1],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.25, 6, 0.7],
        },
      },
      {
        id: "boundary-country-low",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        maxzoom: 5,
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1], ["!", ["has", "claimed_by"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#4f5460",
          "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.65, 3, 1.0, 5, 1.3],
          "line-opacity": 0.85,
        },
      },
      {
        id: "boundary-country-high",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        minzoom: 5,
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#555a66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.3, 12, 2.2],
          "line-opacity": 0.9,
        },
      },
      {
        id: "water-labels-point",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "water_name",
        filter: ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 0, 10, 4, 12],
          "text-max-width": 8,
        },
        paint: {
          "text-color": "#5e6472",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.2,
        },
      },
      {
        id: "water-labels-line",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "water_name",
        minzoom: 1,
        filter: ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 450,
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-rotation-alignment": "map",
          "text-size": 11,
        },
        paint: {
          "text-color": "#5e6472",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.2,
        },
      },
      {
        id: "continent-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        maxzoom: 3.4,
        filter: [
          "all",
          ["==", ["get", "class"], "continent"],
          ["!", ["in", ["coalesce", ["get", "name:en"], ["get", "name"]], ["literal", ["Afro-Eurasia", "Eurasia", "Americas"]]]],
        ],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Bold"],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.14,
          "text-size": ["interpolate", ["linear"], ["zoom"], 0, 10, 3, 12],
        },
        paint: {
          "text-color": "#858b99",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.4,
        },
      },
      {
        id: "country-labels-major",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        maxzoom: 6.5,
        filter: ["all", ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false], ["==", ["get", "class"], "country"], ["<=", ["get", "rank"], 1]],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 0, 10, 3, 12.5, 5, 14],
          "text-max-width": 9,
        },
        paint: {
          "text-color": "#a8aeb9",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.4,
        },
      },
      {
        id: "country-labels-minor",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        minzoom: 2.0,
        maxzoom: 8,
        filter: ["all", ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false], ["==", ["get", "class"], "country"], [">=", ["get", "rank"], 2]],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 2.0, 9.5, 5, 12],
          "text-max-width": 8,
        },
        paint: {
          "text-color": "#949aa6",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.3,
        },
      },
      {
        id: "state-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        minzoom: 4.2,
        maxzoom: 8,
        filter: ["all", ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false], ["==", ["get", "class"], "state"]],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.08,
          "text-size": 10,
        },
        paint: {
          "text-color": "#747985",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.2,
        },
      },
      {
        id: "city-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        minzoom: 4.5,
        filter: ["all", ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false], ["in", ["get", "class"], ["literal", ["city", "town"]]]],
        layout: {
          "text-field": PLACE_NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 9.5, 10, 12.5],
          "text-max-width": 8,
        },
        paint: {
          "text-color": "#9ca2ae",
          "text-halo-color": LABEL_HALO,
          "text-halo-width": 1.2,
        },
      },
    ],
  };
}

function addLayers(map: MapLibre) {
  if (map.getSource("countries")) return;
  const beforeBorders = map.getLayer("boundary-country-low") ? "boundary-country-low" : undefined;
  map.addSource("countries", { type: "geojson", data: worldBoundaries as FeatureCollection });
  map.addLayer(
    {
      id: "country-heat",
      type: "fill",
      source: "countries",
      paint: { "fill-color": "#ff4a3d", "fill-opacity": 0 },
    },
    beforeBorders,
  );
  // A red hairline carries the heat; a strong fill would muddy the terrain beneath it.
  map.addLayer(
    {
      id: "country-heat-line",
      type: "line",
      source: "countries",
      paint: { "line-color": "#ff6a5c", "line-width": 0.9, "line-opacity": 0 },
    },
    beforeBorders,
  );
  map.addLayer(
    {
      id: "country-outage",
      type: "line",
      source: "countries",
      filter: ["in", ["get", "iso_3166_1"], ["literal", []]],
      paint: {
        "line-color": "#5ec8ff",
        "line-width": 1.2,
        "line-dasharray": [2, 2],
        "line-opacity": 0.8,
      },
    },
    beforeBorders,
  );

  // Live astronomical solar day/night hemisphere & twilight terminator
  map.addSource("solar-night", { type: "geojson", data: EMPTY });
  map.addSource("solar-terminator", { type: "geojson", data: EMPTY });
  map.addLayer(
    {
      id: "solar-night-fill",
      type: "fill",
      source: "solar-night",
      paint: {
        "fill-color": "#02050d",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.34, 5, 0.22, 8, 0],
      },
    },
    beforeBorders,
  );
  map.addLayer(
    {
      id: "solar-terminator-glow",
      type: "line",
      source: "solar-terminator",
      paint: {
        "line-color": "#38bdf8",
        "line-width": 5,
        "line-blur": 4,
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.24, 6, 0.12, 8, 0],
      },
    },
    beforeBorders,
  );
  map.addLayer(
    {
      id: "solar-terminator-line",
      type: "line",
      source: "solar-terminator",
      paint: {
        "line-color": "#fbbf24",
        "line-width": 1.1,
        "line-dasharray": [4, 4],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.48, 6, 0.25, 8, 0],
      },
    },
    beforeBorders,
  );

  // Tactical cyber graticule (lat/lon coordinate grid)
  map.addSource("graticule", { type: "geojson", data: graticuleFeatures() });
  map.addLayer(
    {
      id: "graticule-lines",
      type: "line",
      source: "graticule",
      paint: {
        "line-color": "rgba(6, 182, 212, 0.12)",
        "line-width": 0.65,
        "line-dasharray": [2, 4],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 0, 1, 6.5, 0.6, 8.5, 0],
      },
    },
    beforeBorders,
  );
  map.addLayer(
    {
      id: "graticule-equator",
      type: "line",
      source: "graticule",
      filter: ["any", ["==", ["get", "lat"], 0], ["==", ["get", "lon"], 0]],
      paint: {
        "line-color": "rgba(6, 182, 212, 0.32)",
        "line-width": 1.0,
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 0, 1, 6.5, 0.7, 8.5, 0],
      },
    },
    beforeBorders,
  );

  // Submarine internet fiber cables
  map.addSource("submarine-cables", { type: "geojson", data: submarineCables as FeatureCollection });
  map.addLayer({
    id: "submarine-cables-glow",
    type: "line",
    source: "submarine-cables",
    paint: {
      "line-color": "#06b6d4",
      "line-width": 2.5,
      "line-opacity": 0.25,
      "line-blur": 2,
    },
  });
  map.addLayer({
    id: "submarine-cables-line",
    type: "line",
    source: "submarine-cables",
    paint: {
      "line-color": "#22d3ee",
      "line-width": 0.8,
      "line-opacity": 0.5,
      "line-dasharray": [4, 2],
    },
  });

  map.addSource("arcs", { type: "geojson", data: EMPTY, lineMetrics: true });
  map.addLayer({
    id: "arcs",
    type: "line",
    source: "arcs",
    layout: { "line-cap": "round" },
    paint: {
      "line-width": 1.6,
      "line-opacity": 0.65,
      "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(222,222,222,0)", 1, "rgba(222,222,222,0)"],
    },
  });

  map.addSource("outages", { type: "geojson", data: EMPTY });
  map.addLayer({
    id: "outage-ring",
    type: "circle",
    source: "outages",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 7, 5, 14],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#5ec8ff",
      "circle-stroke-width": 1,
      "circle-stroke-opacity": 0.7,
      "circle-pitch-alignment": "map",
    },
  });

  map.addSource("botnet-c2", { type: "geojson", data: EMPTY, promoteId: "id" });
  map.addLayer({
    id: "botnet-c2-halo",
    type: "circle",
    source: "botnet-c2",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 8, 6, 18],
      "circle-color": "#d946ef",
      "circle-opacity": 0.22,
      "circle-blur": 0.85,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "botnet-c2-pulse",
    type: "circle",
    source: "botnet-c2",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 5, 6, 12],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#f0abfc",
      "circle-stroke-width": 1.4,
      "circle-stroke-opacity": 0.85,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "botnet-c2-core",
    type: "circle",
    source: "botnet-c2",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 2.5, 6, 5],
      "circle-color": "#fae8ff",
      "circle-stroke-color": "#c026d3",
      "circle-stroke-width": 1.2,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "botnet-c2-selected",
    type: "circle",
    source: "botnet-c2",
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 10, 6, 20],
      "circle-color": "rgba(217, 70, 239, 0.14)",
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.8,
      "circle-stroke-opacity": 0.95,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "botnet-c2-labels",
    type: "symbol",
    source: "botnet-c2",
    minzoom: 4.5,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 9.5, 8, 12],
      "text-offset": [0, 1.2],
      "text-anchor": "top",
    },
    paint: {
      "text-color": "#f0abfc",
      "text-halo-color": "rgba(10,5,15,0.95)",
      "text-halo-width": 1.4,
    },
  });

  map.addSource("incidents", { type: "geojson", data: EMPTY, promoteId: "id" });
  const sizeBySeverity = (base: number) => radiusExpr(base);

  map.addLayer({
    id: "incident-halo",
    type: "circle",
    source: "incidents",
    paint: {
      "circle-radius": sizeBySeverity(5.5),
      "circle-color": ["get", "color"],
      "circle-opacity": ["case", ["==", ["get", "hollow"], 1], 0.05, 0.16],
      "circle-blur": 0.9,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "incident-pulse",
    type: "circle",
    source: "incidents",
    filter: ["==", ["get", "fresh"], 1],
    paint: {
      "circle-radius": sizeBySeverity(4),
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": ["get", "color"],
      "circle-stroke-width": 1.2,
      "circle-stroke-opacity": 0.6,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "incident-core",
    type: "circle",
    source: "incidents",
    paint: {
      "circle-radius": sizeBySeverity(2.1),
      "circle-color": ["case", ["==", ["get", "hollow"], 1], "rgba(5,5,5,0.6)", ["get", "color"]],
      "circle-stroke-color": [
        "case",
        ["boolean", ["feature-state", "selected"], false],
        "#ffffff",
        ["boolean", ["feature-state", "hover"], false],
        "#ffffff",
        ["==", ["get", "hollow"], 1],
        ["get", "color"],
        "rgba(5,5,5,0.85)",
      ],
      "circle-stroke-width": [
        "case",
        ["boolean", ["feature-state", "selected"], false],
        2,
        ["boolean", ["feature-state", "hover"], false],
        2.2,
        ["==", ["get", "hollow"], 1],
        1.2,
        0.8,
      ],
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "incident-selected",
    type: "circle",
    source: "incidents",
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": sizeBySeverity(7),
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#f2f2f2",
      "circle-stroke-width": 1.4,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "incident-labels",
    type: "symbol",
    source: "incidents",
    minzoom: 4.2,
    layout: {
      "text-field": ["get", "victim"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 2.2, 10, 6, 13],
      "text-offset": [0, 1.1],
      "text-anchor": "top",
      "text-max-width": 10,
      "text-optional": true,
      "text-letter-spacing": 0.02,
    },
    paint: {
      "text-color": "#f2f2f2",
      "text-halo-color": "rgba(7,8,10,0.92)",
      "text-halo-width": 1.4,
    },
  });
}

export function Globe({ incidents, outages, botnetC2s = [], countryCounts, padding, onHover, onCluster }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const readyRef = useRef(false);
  const interactingRef = useRef(false);
  const lastSelectedRef = useRef<string | null>(null);
  const setMap = useMapInstance((s) => s.setMap);
  const setReady = useMapInstance((s) => s.setReady);
  const ready = useMapInstance((s) => s.ready);
  const selectedId = useSituation((s) => s.selectedId);
  const selectedC2Id = useSituation((s) => s.selectedC2Id);
  const select = useSituation((s) => s.select);
  const selectC2 = useSituation((s) => s.selectC2);
  const cinema = useSituation((s) => s.cinema);
  const layers = useSituation((s) => s.layers);
  const hoverRef = useRef(onHover);
  const clusterRef = useRef(onCluster);
  const incidentsRef = useRef(incidents);
  const botnetC2sRef = useRef(botnetC2s);
  const layersRef = useRef(layers);
  const arcAnimFrameRef = useRef<number | null>(null);
  const byId = useMemo(() => new Map(incidents.map((incident) => [incident.id, incident])), [incidents]);
  const byIdRef = useRef(byId);
  // Map event handlers read the latest props through refs, synced after each commit.
  useLayoutEffect(() => {
    hoverRef.current = onHover;
    clusterRef.current = onCluster;
    incidentsRef.current = incidents;
    botnetC2sRef.current = botnetC2s;
    layersRef.current = layers;
    byIdRef.current = byId;
  });

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let instance: MapLibre | null = null;
    let resizeObserver: ResizeObserver | null = null;

    try {
      ensureMapRuntime();
      const mobile = window.matchMedia("(max-width: 768px)").matches;
      instance = new MapLibre({
        container: containerRef.current,
        style: createBaseStyle(),
        center: initialCenter(),
        zoom: mobile ? 0.85 : 1.32,
        minZoom: 0.6,
        maxZoom: 16,
        attributionControl: false,
        maplibreLogo: false,
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
      });
    } catch (err) {
      console.warn("[Globe] MapLibre GL failed to initialize:", err);
      return;
    }

    const map = instance;
    map.on("error", (e) => {
      // Prevent uncaught errors from bubbling
      console.warn("[Globe Notice]", e.error?.message || e);
    });

    map.addControl(new AttributionControl({ compact: true }), "top-left");
    mapRef.current = map;
    setMap(map);
    // Observe the actual container as well as window resize events, including breakpoint changes.
    resizeObserver = new ResizeObserver(() => {
      const container = containerRef.current;
      const canvas = map.getCanvas();
      if (container && (canvas.clientWidth !== container.clientWidth || canvas.clientHeight !== container.clientHeight)) map.resize();
    });
    resizeObserver.observe(containerRef.current);
    // Exposed for development, screenshot mode (?still), and automated demo recording (?demo).
    if (
      process.env.NODE_ENV !== "production" ||
      new URLSearchParams(window.location.search).has("still") ||
      new URLSearchParams(window.location.search).has("demo")
    ) {
      (window as unknown as { __map: MapLibre }).__map = map;
    }

    let styleInitialized = false;
    let attribToggledByUser = false;
    const collapseCompactAttrib = () => {
      if (attribToggledByUser) return;
      const attrib = map.getContainer().querySelector<HTMLElement>(".maplibregl-ctrl-attrib.maplibregl-compact");
      if (!attrib) return;
      attrib.classList.remove("maplibregl-compact-show");
      attrib.removeAttribute("open");
    };
    map
      .getContainer()
      .querySelector(".maplibregl-ctrl-attrib")
      ?.addEventListener(
        "click",
        () => {
          attribToggledByUser = true;
        },
        { capture: true, once: true },
      );
    map.on("sourcedata", () => {
      if (!attribToggledByUser) queueMicrotask(collapseCompactAttrib);
    });
    const onStyleReady = () => {
      if (styleInitialized) return;
      styleInitialized = true;
      map.setProjection({ type: "globe" });
      addLayers(map);
      collapseCompactAttrib();
      map.once("idle", collapseCompactAttrib);
      readyRef.current = true;
      setReady(true);
    };
    map.on("style.load", onStyleReady);
    if (map.isStyleLoaded()) onStyleReady();

    const reach = window.matchMedia("(pointer: coarse)").matches ? 24 : 14;
    let hoveredPin: string | null = null;
    const setHovered = (id: string | null) => {
      if (hoveredPin === id) return;
      tryStyle(() => {
        if (hoveredPin) map.setFeatureState({ source: "incidents", id: hoveredPin }, { hover: false });
        if (id) map.setFeatureState({ source: "incidents", id }, { hover: true });
      });
      hoveredPin = id;
    };
    map.on("click", (event) => {
      if (layersRef.current.botnets) {
        const c2Hits = map.queryRenderedFeatures(event.point, { layers: ["botnet-c2-core", "botnet-c2-pulse"] });
        if (c2Hits.length > 0 && c2Hits[0].properties?.id) {
          soundEngine.playSonarPing();
          selectC2(String(c2Hits[0].properties.id));
          return;
        }
      }
      const hits = layersRef.current.incidents ? pinsNear(map, incidentsRef.current, event.point, reach) : [];
      // Pins stacked within a few pixels of each other cannot be told apart by aim: list them.
      const stacked = hits.filter((hit) => hit.distance - (hits[0]?.distance ?? 0) <= 8);
      if (stacked.length > 1 && clusterRef.current) {
        const found = stacked.map((hit) => byIdRef.current.get(hit.id)).filter((incident): incident is Incident => Boolean(incident));
        clusterRef.current(found, { x: event.point.x, y: event.point.y, lng: event.lngLat.lng, lat: event.lngLat.lat });
        return;
      }
      select(hits[0]?.id ?? null);
    });
    map.on("mousemove", (event) => {
      const id = layersRef.current.incidents ? (pinsNear(map, incidentsRef.current, event.point, reach)[0]?.id ?? null) : null;
      const c2Hover =
        !id && layersRef.current.botnets && map.getLayer("botnet-c2-core")
          ? map.queryRenderedFeatures(event.point, { layers: ["botnet-c2-core", "botnet-c2-pulse"] }).length > 0
          : false;
      map.getCanvas().style.cursor = id || c2Hover ? "pointer" : "";
      setHovered(id);
      const incident = id ? byIdRef.current.get(id) : undefined;
      hoverRef.current?.(incident ?? null, incident ? { x: event.point.x, y: event.point.y } : null);
    });
    map.on("mouseout", () => {
      setHovered(null);
      hoverRef.current?.(null, null);
    });

    const markInteracting = () => {
      interactingRef.current = true;
    };
    const release = () => {
      window.setTimeout(() => {
        interactingRef.current = false;
      }, 4000);
    };
    map.on("mousedown", markInteracting);
    map.on("touchstart", markInteracting);
    map.on("wheel", markInteracting);
    map.on("mouseup", release);
    map.on("touchend", release);
    map.on("wheel", release);

    return () => {
      resizeObserver?.disconnect();
      readyRef.current = false;
      setReady(false);
      setMap(null);
      map?.remove();
      mapRef.current = null;
    };
  }, [select, selectC2, setMap, setReady]);

  // Hero framing: the globe is fitted to the free space (right of the panel, below the nav) and
  // returns there when a dossier closes. Once the visitor zooms by hand we leave the camera alone.
  const userZoomedRef = useRef(false);
  const wasCinemaRef = useRef(false);
  const calibrationRef = useRef<number | null>(null);
  const paddingRef = useRef(padding);
  useLayoutEffect(() => {
    paddingRef.current = padding;
  });

  const fittedZoom = useCallback((map: MapLibre) => {
    const canvas = map.getCanvas();
    const p = paddingRef.current;
    const availW = canvas.clientWidth - p.left - p.right;
    const availH = canvas.clientHeight - p.top - p.bottom;
    const target = Math.max(110, Math.min(440, availH * 0.37, availW * 0.4));
    if (calibrationRef.current === null && map.getPitch() < 1) {
      const { r } = globeCircle(map);
      if (r > 0) calibrationRef.current = r / 2 ** map.getZoom();
    }
    const k = calibrationRef.current;
    return k ? Math.log2(target / k) : map.getZoom();
  }, []);

  const previousLeftPadding = useRef(padding.left);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const sidebarChanged = previousLeftPadding.current !== padding.left;
    previousLeftPadding.current = padding.left;
    // MapLibre owns this element, so keep its credits clear of the sidebar and its reopen control.
    const credits = map.getContainer().querySelector<HTMLElement>(".maplibregl-ctrl-top-left");
    if (credits) {
      const mobile = window.matchMedia("(max-width: 767px)").matches;
      credits.style.left = `${mobile ? 0 : Math.max(0, padding.left - 8)}px`;
      credits.style.top = `${mobile ? padding.top : padding.left ? padding.top - 2 : padding.top + 48}px`;
    }
    const state = useSituation.getState();
    if (state.cinema) {
      wasCinemaRef.current = true;
      return;
    }
    if (wasCinemaRef.current) {
      wasCinemaRef.current = false;
      return; // Handled smoothly by the cinema exit subscriber below
    }
    const hero = !state.selectedId && !state.selectedCve && !state.selectedC2Id && !state.selectedSatellite && !userZoomedRef.current;
    // Do not cancel an in-flight dossier/C2 flyTo camera animation when panel padding settles;
    // flyToIncident already receives the updated padding via paddingRef.current.
    if (!hero && map.isMoving()) return;
    map.easeTo({
      padding: { left: padding.left, right: padding.right, bottom: padding.bottom, top: padding.top },
      ...(hero ? { zoom: fittedZoom(map), pitch: 0 } : {}),
      // Follow the resize handle immediately instead of repeatedly restarting a camera animation.
      duration: sidebarChanged || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500,
    });
  }, [padding.left, padding.right, padding.bottom, padding.top, ready, fittedZoom]);

  // Leaving cinema mode always returns smoothly to the hero framing without tile storms.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let frame = 0;
    const unsubscribe = useSituation.subscribe((state, prev) => {
      if (!prev.cinema || state.cinema) return;
      // Next frame: the store notifies before React commits, and cinema's cleanup stops the camera.
      frame = requestAnimationFrame(() => {
        userZoomedRef.current = false;
        map.stop();
        const p = paddingRef.current;
        map.easeTo({
          padding: { left: p.left, right: p.right, bottom: p.bottom, top: p.top },
          zoom: fittedZoom(map),
          pitch: 0,
          bearing: 0,
          duration: 800,
          essential: true,
        });
      });
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [ready, fittedZoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const onZoomStart = (event: object) => {
      if ("originalEvent" in event && event.originalEvent) userZoomedRef.current = true;
    };
    const onResize = () => {
      const state = useSituation.getState();
      if (!userZoomedRef.current && !state.selectedId && !state.selectedC2Id && !state.selectedSatellite && !state.cinema) {
        map.jumpTo({ zoom: fittedZoom(map) });
      }
    };
    map.on("zoomstart", onZoomStart);
    window.addEventListener("resize", onResize);
    return () => {
      map.off("zoomstart", onZoomStart);
      window.removeEventListener("resize", onResize);
    };
  }, [ready, fittedZoom]);

  // Push incident data whenever the filtered set changes. The first load drops the pins in, oldest first.
  const arrivedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("incidents") as GeoJSONSource | undefined)?.setData(incidentFeatures(incidents, Date.now()));
    const selected = selectedId ? byIdRef.current.get(selectedId) : undefined;
    (map.getSource("arcs") as GeoJSONSource | undefined)?.setData(arcFeatures(selected, incidents));
    if (arrivedRef.current || !incidents.length) return;
    arrivedRef.current = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(window.location.search).has("still");
    if (reduced) return;
    const start = performance.now();
    const duration = 2200;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      // Each pin grows over the last 30% of its own slot; rank spreads the slots over the run.
      const scale = ["min", 1, ["max", 0, ["/", ["-", t * 1.3, ["*", ["get", "rank"], 1]], 0.3]]];
      tryStyle(() => {
        for (const [id, base] of SIZED_LAYERS)
          if (map.getLayer(id)) map.setPaintProperty(id, "circle-radius", t < 1 ? radiusExpr(base, scale) : radiusExpr(base));
      });
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [incidents, ready, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("outages") as GeoJSONSource | undefined)?.setData(outageFeatures(outages));
    const isos = outages.map((outage) => outage.country).filter(Boolean);
    return applyStyle(map, () => map.setFilter("country-outage", ["in", ["get", "iso_3166_1"], ["literal", isos]]));
  }, [outages, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("botnet-c2") as GeoJSONSource | undefined)?.setData(botnetFeatures(botnetC2s));
  }, [botnetC2s, ready]);

  // Highlight selected C2 node on the 3D globe and smoothly return to hero view when closed.
  const lastSelectedC2Ref = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const previousC2 = lastSelectedC2Ref.current;
    lastSelectedC2Ref.current = selectedC2Id;
    const cancelFilter = applyStyle(map, () => map.setFilter("botnet-c2-selected", ["==", ["get", "id"], selectedC2Id ?? ""]));
    if (selectedC2Id && !cinema) {
      const target = botnetC2sRef.current.find((n) => n.id === selectedC2Id);
      if (target && target.country !== "XX" && (target.lat !== 0 || target.lon !== 0)) {
        flyToIncident(map, target.lon, target.lat, { zoom: Math.max(map.getZoom(), 4.6), pitch: 36, padding: paddingRef.current });
      }
    } else if (!selectedC2Id && previousC2 && !cinema) {
      const state = useSituation.getState();
      if (!state.selectedId && !state.selectedCve && !state.selectedSatellite) {
        userZoomedRef.current = false;
        map.flyTo({ zoom: fittedZoom(map), pitch: 0, bearing: 0, duration: 1500, curve: 1.3, essential: true });
      }
    }
    return cancelFilter;
  }, [selectedC2Id, ready, cinema, fittedZoom]);

  // Real-time astronomical solar day/night terminator updates every 60 seconds.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const syncTerminator = () => {
      const { nightPolygon, terminatorLine } = buildSolarTerminatorGeoJson(Date.now());
      (map.getSource("solar-night") as GeoJSONSource | undefined)?.setData(nightPolygon);
      (map.getSource("solar-terminator") as GeoJSONSource | undefined)?.setData(terminatorLine);
    };
    syncTerminator();
    if (new URLSearchParams(window.location.search).has("still")) return;
    const id = window.setInterval(syncTerminator, 60_000);
    return () => window.clearInterval(id);
  }, [ready]);

  // Country heat: share of incidents, capped so one country does not wash out the rest.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const entries = Object.entries(countryCounts).filter(([, count]) => count > 0);
    if (!entries.length)
      return applyStyle(map, () => {
        map.setPaintProperty("country-heat", "fill-opacity", 0);
        map.setPaintProperty("country-heat-line", "line-opacity", 0);
      });
    const max = Math.max(...entries.map(([, count]) => count));
    const byCount = (base: number, range: number) => {
      const match: unknown[] = ["match", ["get", "iso_3166_1"]];
      for (const [iso, count] of entries) match.push(iso, Number((base + range * Math.sqrt(count / max)).toFixed(3)));
      match.push(0);
      return match as unknown as number;
    };
    return applyStyle(map, () => {
      map.setPaintProperty("country-heat", "fill-opacity", byCount(0.03, 0.09));
      map.setPaintProperty("country-heat-line", "line-opacity", byCount(0.3, 0.5));
    });
  }, [countryCounts, ready]);

  // Layer toggles.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const set = (ids: string[], on: boolean) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none"));
    return applyStyle(map, () => {
      set(["incident-halo", "incident-pulse", "incident-core", "incident-selected", "incident-labels"], layers.incidents);
      set(["country-heat", "country-heat-line"], layers.countries);
      set(["country-outage", "outage-ring"], layers.outages);
      set(["arcs"], layers.arcs);
      set(["submarine-cables-glow", "submarine-cables-line"], layers.cables);
      set(["botnet-c2-halo", "botnet-c2-pulse", "botnet-c2-core", "botnet-c2-selected", "botnet-c2-labels"], layers.botnets);
      set(["solar-night-fill", "solar-terminator-glow", "solar-terminator-line"], layers.terminator);
      set(["graticule-lines", "graticule-equator"], layers.grid);
    });
  }, [layers, ready]);

  // Selection: highlight, fly, and draw related arcs (same actor or same CVE).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (arcAnimFrameRef.current) {
      cancelAnimationFrame(arcAnimFrameRef.current);
      arcAnimFrameRef.current = null;
    }
    const previous = lastSelectedRef.current;
    if (previous && previous !== selectedId) map.setFeatureState({ source: "incidents", id: previous }, { selected: false });
    lastSelectedRef.current = selectedId;
    const cancelFilter = applyStyle(map, () => map.setFilter("incident-selected", ["==", ["get", "id"], selectedId ?? ""]));
    const selected = selectedId ? byIdRef.current.get(selectedId) : undefined;
    if (selectedId) map.setFeatureState({ source: "incidents", id: selectedId }, { selected: true });
    (map.getSource("arcs") as GeoJSONSource | undefined)?.setData(arcFeatures(selected, incidentsRef.current));
    if (selected && !cinema) flyToIncident(map, selected.lon, selected.lat, { zoom: Math.max(map.getZoom(), 3.4), pitch: 25, padding: paddingRef.current });
    if (!selected && previous && !cinema) {
      userZoomedRef.current = false;
      map.flyTo({ zoom: fittedZoom(map), pitch: 0, bearing: 0, duration: 1800, curve: 1.3, essential: true });
    }
    if (selected) {
      // Draw the focused incident arcs in.
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / 1400));
        if (!map.getLayer("arcs")) return;
        const head = Math.max(0.002, Math.min(0.996, easeOut(t)));
        const fade = Math.min(0.998, head + 0.002);
        tryStyle(() =>
          map.setPaintProperty(
            "arcs",
            "line-gradient",
            t >= 1
              ? ["interpolate", ["linear"], ["line-progress"], 0, "#dedede", 1, "#dedede"]
              : ["interpolate", ["linear"], ["line-progress"], 0, "#dedede", head, "#dedede", fade, "rgba(222,222,222,0)", 1, "rgba(222,222,222,0)"],
          ),
        );
        if (t < 1) {
          arcAnimFrameRef.current = requestAnimationFrame(step);
        } else {
          arcAnimFrameRef.current = null;
        }
      };
      arcAnimFrameRef.current = requestAnimationFrame(step);
    } else {
      // Subtle persistent campaign corridor lines for active threat groups
      tryStyle(() =>
        map.setPaintProperty(
          "arcs",
          "line-gradient",
          [
            "interpolate",
            ["linear"],
            ["line-progress"],
            0,
            "rgba(6, 182, 212, 0.25)",
            0.5,
            "rgba(255, 255, 255, 0.45)",
            1,
            "rgba(6, 182, 212, 0.25)",
          ],
        ),
      );
    }
    return () => {
      cancelFilter();
      if (arcAnimFrameRef.current) {
        cancelAnimationFrame(arcAnimFrameRef.current);
        arcAnimFrameRef.current = null;
      }
    };
  }, [selectedId, ready, cinema, fittedZoom]);

  // Pulse fresh incidents and slowly spin the globe when nobody is touching it.
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    if (!map) return;
    // ?still=1 freezes motion: for screenshots, share-card capture and anyone who prefers it.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(window.location.search).has("still");
    // Nothing pulses or spins under reduced motion, so do not run a loop every frame.
    if (reduced) return;
    let frame = 0;
    let last = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(100, now - last);
      last = now;
      if (document.hidden) return;
      if (now - lastPaint > 40 && map.getLayer("incident-pulse")) {
        lastPaint = now;
        const phase = (now % 2200) / 2200;
        tryStyle(() => {
          map.setPaintProperty("incident-pulse", "circle-stroke-opacity", 0.75 * (1 - phase));
          map.setPaintProperty("incident-pulse", "circle-radius", [
            "interpolate",
            ["linear"],
            ["zoom"],
            1,
            ["*", 4 + phase * 9, ["+", 0.8, ["*", 0.35, ["get", "severity"]]]],
            6,
            ["*", 9 + phase * 18, ["+", 0.8, ["*", 0.35, ["get", "severity"]]]],
          ] as unknown as number);
        });
      }
      const sit = useSituation.getState();
      const locked = Boolean(sit.selectedId || sit.selectedC2Id || sit.selectedSatellite);
      if (!interactingRef.current && !locked && !sit.cinema && map.getZoom() < 3 && !map.isMoving()) {
        const center = map.getCenter();
        center.lng -= (dt / 1000) * 2.2;
        map.setCenter(center);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  return <div ref={containerRef} className="absolute inset-0 h-full w-full" aria-label="Globe of cyber incidents" role="application" />;
}

function easeOut(t: number) {
  return 1 - Math.pow(1 - t, 3);
}
