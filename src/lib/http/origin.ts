import "server-only";

import { SITE_URL } from "@/lib/site";

/**
 * Rejects cross-site browser requests on state-changing or cost-bearing POST endpoints.
 * Checks both the Fetch Metadata header (`Sec-Fetch-Site`) and `Origin` when present.
 */
export function isAllowedOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite.toLowerCase() === "cross-site") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const reqOrigin = new URL(request.url).origin;
    const siteOrigin = new URL(SITE_URL).origin;
    return origin === reqOrigin || origin === siteOrigin;
  } catch {
    return false;
  }
}
