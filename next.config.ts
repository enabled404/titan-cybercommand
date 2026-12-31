import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

const OPENFREEMAP = "https://tiles.openfreemap.org";
const NASA_GIBS = "https://gibs.earthdata.nasa.gov";
const CLOUDFLARE_DOH = "https://cloudflare-dns.com";
const GOOGLE_DOH = "https://dns.google";

// Report-only for now: violations show in the console without breaking anything. Inline scripts stay
// allowed because the pages are static (ISR) and nonces would force them to render per request.
// MapLibre GL needs blob: workers and data:/blob: images; OpenFreeMap serves vector tiles & fonts;
// NASA GIBS serves Blue Marble relief and Black Marble night-lights tiles.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${OPENFREEMAP} ${NASA_GIBS}`,
  `font-src 'self' data: ${OPENFREEMAP}`,
  `connect-src 'self' ${OPENFREEMAP} ${CLOUDFLARE_DOH} ${GOOGLE_DOH} ${NASA_GIBS}${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy-Report-Only", value: csp },
  // Enforce high-leverage non-breaking directives now: prevents clickjacking, plugin execution,
  // <base> hijacking, and cross-origin form exfiltration while keeping static ISR shells fast.
  { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Clipboard and Web Share stay available: the copy and share buttons use them.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const nextConfig: NextConfig = {
  // Partial prerendering with `use cache`: static shells from the CDN, data cached per function.
  cacheComponents: true,
  // Links prefetch only the static shell, and unlisted dynamic routes serve their shell instantly.
  partialPrefetching: true,
  cacheLife: {
    // Override built-in 1-minute failure profile to 10 minutes so flaky upstreams never trigger 60s retry storms.
    minutes: { stale: 5 * MINUTE, revalidate: 10 * MINUTE, expire: HOUR },
    // The live situation picture: hourly revalidation keeps telemetry fresh while minimizing CPU, ISR writes, and origin transfer.
    snapshot: { stale: 30 * MINUTE, revalidate: HOUR, expire: DAY },
    // Free public feeds (CISA, GitHub, IODA, RansomLook) and lists built from the snapshot.
    feed: { stale: HOUR, revalidate: 2 * HOUR, expire: DAY },
    // Per-CVE lookups and runbooks: NVD and OSV change slowly and rate-limit.
    lookup: { stale: 6 * HOUR, revalidate: DAY, expire: 7 * DAY },
    // Shared AI answers on the deployment's key.
    answer: { stale: 2 * HOUR, revalidate: 12 * HOUR, expire: DAY },
    // Paid or slow per-item work whose result does not change: extractions, explainers, finished research.
    paid: { stale: DAY, revalidate: 7 * DAY, expire: 30 * DAY },
  },
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    agentUpgrade: "security",
    // One build worker: collecting page data and prerendering share a single in-process snapshot and
    // explainer cache, instead of each worker rebuilding the pipeline and bursting Valyu's rate limits.
    cpus: 1,
    staticGenerationMinPagesPerWorker: 1000,
    staticGenerationMaxConcurrency: 4,
    staticGenerationRetryCount: 1,
    // Serve CSS via immutable static CDN chunks instead of inlining into every HTML/RSC origin response.
    // Production builds already tree-shake the icon barrel; this skips compiling all of it in dev.
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "www.google.com", pathname: "/s2/favicons" }],
  },
  async headers() {
    const publicEmbedHeaders = [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }];
    return [
      { source: "/:path*", headers: securityHeaders },
      // Public cross-origin data & social preview cards explicitly opt into cross-origin CORP.
      { source: "/api/snapshot", headers: publicEmbedHeaders },
      { source: "/opengraph-image", headers: publicEmbedHeaders },
      { source: "/twitter-image", headers: publicEmbedHeaders },
      { source: "/check/og", headers: publicEmbedHeaders },
      { source: "/brief/opengraph-image", headers: publicEmbedHeaders },
      { source: "/country/:code/opengraph-image", headers: publicEmbedHeaders },
      { source: "/cve/:id/opengraph-image", headers: publicEmbedHeaders },
      { source: "/incident/:id/opengraph-image", headers: publicEmbedHeaders },
    ];
  },
};

export default nextConfig;
