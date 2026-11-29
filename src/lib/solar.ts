import type { FeatureCollection, LineString, Polygon } from "geojson";

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export interface SubsolarPoint {
  lat: number;
  lon: number;
  declinationDeg: number;
}

/**
 * Computes the subsolar geographic point (where the sun is directly overhead)
 * for a given UTC epoch timestamp using standard NOAA/Jean Meeus solar position equations.
 */
export function computeSubsolarPoint(timestampMs: number): SubsolarPoint {
  const julianDay = timestampMs / 86_400_000 + 2_440_587.5;
  const n = julianDay - 2_451_545.0; // Days since J2000.0

  // Mean longitude and mean anomaly of the Sun (degrees)
  const L = (((280.460 + 0.9856474 * n) % 360) + 360) % 360;
  const g = ((((357.528 + 0.9856003 * n) % 360) + 360) % 360) * DEG;

  // Ecliptic longitude (degrees)
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG;

  // Obliquity of the ecliptic
  const epsilon = (23.439 - 0.0000004 * n) * DEG;

  // Solar declination
  const declinationRad = Math.asin(Math.max(-1, Math.min(1, Math.sin(epsilon) * Math.sin(lambda))));
  const declinationDeg = declinationRad * RAD;

  // Equation of time approximation (minutes)
  const rightAscension = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda)) * RAD;
  const raNormalized = ((rightAscension % 360) + 360) % 360;
  const eotDeg = (((L - raNormalized + 540) % 360) - 180);

  // UTC hours into the current day
  const utcMs = ((timestampMs % 86_400_000) + 86_400_000) % 86_400_000;
  const utcHours = utcMs / 3_600_000;

  // Subsolar longitude: at 12:00 UTC the sun is near 0° lon, moving -15°/hour westward
  let lon = (12 - utcHours) * 15 - eotDeg;
  lon = (((lon + 540) % 360) - 180);

  return {
    lat: declinationDeg,
    lon,
    declinationDeg,
  };
}

/**
 * Generates GeoJSON features for the Earth's live astronomical night hemisphere
 * and luminous solar twilight terminator line at `timestampMs`.
 */
export function buildSolarTerminatorGeoJson(timestampMs: number, stepDeg = 2): {
  nightPolygon: FeatureCollection<Polygon>;
  terminatorLine: FeatureCollection<LineString>;
  subsolar: SubsolarPoint;
} {
  const subsolar = computeSubsolarPoint(timestampMs);
  // Avoid tan(0) singularity near exact equinox by clamping declination away from 0
  const safeDeclDeg = Math.abs(subsolar.declinationDeg) < 0.05 ? (subsolar.declinationDeg >= 0 ? 0.05 : -0.05) : subsolar.declinationDeg;
  const tanDecl = Math.tan(safeDeclDeg * DEG);

  const curve: [number, number][] = [];
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const hourAngleRad = (lon - subsolar.lon) * DEG;
    const latRad = Math.atan(-Math.cos(hourAngleRad) / tanDecl);
    const lat = Math.max(-85, Math.min(85, latRad * RAD));
    curve.push([lon, Number(lat.toFixed(3))]);
  }
  if (curve[curve.length - 1][0] !== 180) {
    const hourAngleRad = (180 - subsolar.lon) * DEG;
    const latRad = Math.atan(-Math.cos(hourAngleRad) / tanDecl);
    curve.push([180, Number(Math.max(-85, Math.min(85, latRad * RAD)).toFixed(3))]);
  }

  // Night pole is opposite the sunlit hemisphere. Densify the polar closure edge across
  // longitude so globe projection does not collapse the 180 -> -180 segment across a single meridian,
  // and enforce consistent RFC 7946 counter-clockwise exterior ring winding in both seasons.
  const nightPoleLat = safeDeclDeg >= 0 ? -85 : 85;
  const polarArc: [number, number][] = [];
  for (let lon = 180; lon >= -180; lon -= stepDeg) {
    polarArc.push([lon, nightPoleLat]);
  }
  if (polarArc[polarArc.length - 1][0] !== -180) {
    polarArc.push([-180, nightPoleLat]);
  }

  let ring: [number, number][] = [...curve, ...polarArc, curve[0]];
  // When nightPoleLat is -85 (northern summer), going -180->+180 along curve then +180->-180 along -85
  // is clockwise; reverse to maintain RFC 7946 counter-clockwise exterior ring winding.
  if (nightPoleLat < 0) {
    ring = ring.reverse();
  }

  return {
    subsolar,
    nightPolygon: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            kind: "solar-night",
            subsolarLat: Number(subsolar.lat.toFixed(2)),
            subsolarLon: Number(subsolar.lon.toFixed(2)),
          },
          geometry: {
            type: "Polygon",
            coordinates: [ring],
          },
        },
      ],
    },
    terminatorLine: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            kind: "solar-terminator",
          },
          geometry: {
            type: "LineString",
            coordinates: curve,
          },
        },
      ],
    },
  };
}
