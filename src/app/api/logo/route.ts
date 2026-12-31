import { NextResponse } from "next/server";

import { clientIp, limitResponse, takeLimits } from "@/lib/http/rate-limit";
import { normalizeReconDomain } from "@/lib/recon";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

const MAX_LOGO_BYTES = 262_144; // 256 KB ceiling for favicons

const COMMON_LOGO_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};

async function readBoundedBytes(response: Response, limit: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > limit) return null;
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.byteLength > 0 && buf.byteLength <= limit ? buf : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Favicon proxy. Google's favicon service answers 404 for unknown sites (the browser would
 * otherwise render a generic placeholder), and proxying keeps visitors' IPs away from third parties.
 * Restricted to raster formats only (no SVG script vectors) with bounded streaming payload size.
 */
export async function GET(request: Request) {
  const ip = clientIp(request);
  const limited = limitResponse(
    await takeLimits([
      { key: `logo-burst:${ip}`, limit: 60, windowMs: 60_000 },
      { key: `logo-hour:${ip}`, limit: 600, windowMs: 3_600_000 },
    ]),
  );
  if (limited) return limited;

  const raw =
    new URL(request.url).searchParams
      .get("d")
      ?.toLowerCase()
      .replace(/^www\./, "") ?? "";
  const domain = normalizeReconDomain(raw);
  if (!domain) return new NextResponse(null, { status: 400 });
  const upstream = `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=64`;
  // Edge CDN caches the response for 30 days immutable; skip Next.js Data Cache to avoid redundant ISR writes.
  const res = await fetch(upstream, { cache: "no-store", signal: AbortSignal.timeout(6000) }).catch(() => null);
  if (!res || !res.ok) {
    // A transparent pixel rather than a 404 keeps consoles clean; the client swaps in a monogram.
    // Only a 404 means "no favicon"; a timeout or upstream error is cached briefly so it heals.
    const known = res?.status === 404;
    return new NextResponse(PIXEL, {
      headers: {
        ...COMMON_LOGO_HEADERS,
        "Content-Type": "image/png",
        "Cache-Control": known ? "public, max-age=86400, s-maxage=604800" : "public, max-age=300, s-maxage=300",
        "X-Logo": "missing",
      },
    });
  }
  const rawType = (res.headers.get("content-type") ?? "image/png").split(";")[0].trim();
  const isSafeRaster = /^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|webp|gif)$/i.test(rawType);
  if (!isSafeRaster) {
    return new NextResponse(PIXEL, {
      headers: {
        ...COMMON_LOGO_HEADERS,
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
        "X-Logo": "filtered",
      },
    });
  }
  const body = await readBoundedBytes(res, MAX_LOGO_BYTES);
  if (!body) {
    return new NextResponse(PIXEL, {
      headers: {
        ...COMMON_LOGO_HEADERS,
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "X-Logo": "missing",
      },
    });
  }
  return new NextResponse(Buffer.from(body), {
    headers: {
      ...COMMON_LOGO_HEADERS,
      "Content-Type": rawType,
      "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable",
    },
  });
}
