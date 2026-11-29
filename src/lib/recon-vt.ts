import { cacheLife } from "next/cache";

export interface VirusTotalDomainStats {
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  reputation?: number;
  reportUrl: string;
}

/**
 * Optional, remotely cached VirusTotal domain report enrichment.
 * Only executes when VIRUSTOTAL_API_KEY is configured on the server;
 * guarded by both `"use cache: remote"` and a global rate budget (4/min, 450/day)
 * so bursts can never exhaust VirusTotal free-tier API quotas.
 * Never rejects so callers can safely degrade to the passive VT report URL.
 */
export async function getCachedVirusTotalDomain(domain: string): Promise<VirusTotalDomainStats | null> {
  "use cache: remote";
  const vtKey = process.env.VIRUSTOTAL_API_KEY;
  if (!vtKey) {
    cacheLife("minutes");
    return null;
  }

  // Enforce global VT API spend ceiling on cache misses before making an upstream call.
  const { takeLimits } = await import("@/lib/http/rate-limit");
  const budget = await takeLimits([
    { key: "shared:virustotal:minute", limit: 4, windowMs: 60_000 },
    { key: "shared:virustotal:day", limit: 450, windowMs: 86_400_000 },
  ]);
  if (!budget.allowed) {
    cacheLife("minutes");
    return null;
  }

  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/domains/${encodeURIComponent(domain)}`, {
      headers: { "x-apikey": vtKey, Accept: "application/json" },
      signal: AbortSignal.timeout(3_500),
    });
    if (!res.ok) {
      cacheLife("minutes");
      return null;
    }
    const data = (await res.json()) as {
      data?: {
        attributes?: {
          reputation?: number;
          last_analysis_stats?: {
            malicious?: number;
            suspicious?: number;
            harmless?: number;
            undetected?: number;
          };
        };
      };
    };
    const stats = data.data?.attributes?.last_analysis_stats;
    if (!stats) {
      cacheLife("minutes");
      return null;
    }
    cacheLife("lookup");
    return {
      malicious: stats.malicious ?? 0,
      suspicious: stats.suspicious ?? 0,
      harmless: stats.harmless ?? 0,
      undetected: stats.undetected ?? 0,
      reputation: data.data?.attributes?.reputation,
      reportUrl: `https://www.virustotal.com/gui/domain/${encodeURIComponent(domain)}`,
    };
  } catch {
    cacheLife("minutes");
    return null;
  }
}
