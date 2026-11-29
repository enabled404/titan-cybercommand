import "server-only";

import { cacheLife } from "next/cache";

import { type Fetched, settle, unwrap } from "@/lib/fetched";
import { withLastGood } from "@/lib/sources/last-good";
import type { DShieldTopIp, InfoConLevel, LiveTelemetry, PhishingSample } from "@/lib/types";

const UA = "TitanCyberCommand/1.0 (+https://github.com/enabled404/titan-cybercommand)";

const INFOCON_URL = "https://isc.sans.edu/api/infocon?json";
const DSHIELD_TOP_IPS_URL = "https://isc.sans.edu/api/topips/records/15?json";
const OPENPHISH_URL = "https://openphish.com/feed.txt";
const EMERGING_THREATS_URL = "https://rules.emergingthreats.net/blockrules/compromised-ips.txt";

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

const BRAND_PATTERNS: [RegExp, string][] = [
  [/microsoft|office365|o365|outlook|onedrive|sharepoint|live\.com/i, "Microsoft"],
  [/apple|icloud|appleid/i, "Apple"],
  [/paypal/i, "PayPal"],
  [/google|gmail|gdocs/i, "Google"],
  [/amazon|aws/i, "Amazon"],
  [/dhl|fedex|ups|usps|post/i, "Logistics / Post"],
  [/coinbase|binance|metamask|ledger|trezor|crypto|wallet/i, "Crypto / Web3"],
  [/chase|wellsfargo|bankofamerica|citibank|hsbc|barclays|santander|bank/i, "Banking"],
  [/facebook|meta|instagram|whatsapp/i, "Meta"],
  [/netflix|spotify|adobe|docusign|dropbox/i, "SaaS / Media"],
  [/steam|roblox|discord|telegram/i, "Gaming / Chat"],
  [/xfinity|att|verizon|vodafone|orange/i, "Telecom"],
];

export function defangUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/^https:\/\//i, "hxxps://")
    .replace(/^http:\/\//i, "hxxp://")
    .replace(/\./g, "[.]");
}

export function inferPhishingBrand(urlText: string): string | undefined {
  for (const [pattern, brand] of BRAND_PATTERNS) {
    if (pattern.test(urlText)) return brand;
  }
  return undefined;
}

export function parseOpenPhishFeed(rawText: string): LiveTelemetry["phishing"] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^https?:\/\//i.test(line));

  const domains = new Set<string>();
  const brandCounts = new Map<string, number>();
  const samples: PhishingSample[] = [];

  for (const line of lines) {
    let host = "";
    try {
      host = new URL(line).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (!host) continue;
    domains.add(host);
    const brand = inferPhishingBrand(line);
    if (brand) {
      brandCounts.set(brand, (brandCounts.get(brand) ?? 0) + 1);
    }
    if (samples.length < 18) {
      samples.push({
        defangedUrl: defangUrl(line.slice(0, 120)),
        domain: host,
        brand,
      });
    }
  }

  const topBrands = [...brandCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([brand, count]) => ({ brand, count }));

  return {
    activeUrls: lines.length,
    uniqueDomains: domains.size,
    topBrands,
    samples,
  };
}

export function parseCompromisedIps(rawText: string): string[] {
  const ips: string[] = [];
  const seen = new Set<string>();
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (IPV4_RE.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      ips.push(trimmed);
    }
  }
  return ips;
}

function normalizeInfoCon(raw: unknown): InfoConLevel {
  const value = String(raw ?? "").toLowerCase();
  if (value === "yellow" || value === "orange" || value === "red") return value;
  return "green";
}

export const EMPTY_LIVE_TELEMETRY: LiveTelemetry = {
  infocon: "green",
  dshieldTopIps: [],
  phishing: {
    activeUrls: 0,
    uniqueDomains: 0,
    topBrands: [],
    samples: [],
  },
  compromisedHostsCount: 0,
  compromisedSample: [],
};

/**
 * Fetches live zero-auth global threat sensor telemetry:
 * - SANS ISC InfoCon condition
 * - SANS DShield top attacking IPv4 sources
 * - OpenPhish active phishing URLs & targeted brands
 * - Proofpoint Emerging Threats compromised host IPs
 */
export async function getLiveTelemetry(): Promise<LiveTelemetry> {
  return unwrap(await getLiveTelemetryFetched());
}

async function getLiveTelemetryFetched(): Promise<Fetched<LiveTelemetry>> {
  "use cache: remote";
  const result = await settle(async () => {
    return withLastGood("live-sensor-telemetry", async () => {
      const [infoconRes, dshieldRes, openPhishRes, etRes] = await Promise.allSettled([
        fetch(INFOCON_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(4_500) }),
        fetch(DSHIELD_TOP_IPS_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(4_500) }),
        fetch(OPENPHISH_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5_000) }),
        fetch(EMERGING_THREATS_URL, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5_000) }),
      ]);

      let infocon: InfoConLevel = "green";
      const infoconOk = infoconRes.status === "fulfilled" && infoconRes.value.ok;
      if (infoconOk) {
        const data = (await infoconRes.value.json().catch(() => null)) as { status?: string } | null;
        infocon = normalizeInfoCon(data?.status);
      }

      let dshieldTopIps: DShieldTopIp[] = [];
      if (dshieldRes.status === "fulfilled" && dshieldRes.value.ok) {
        const rawList = (await dshieldRes.value.json().catch(() => null)) as
          | { rank?: number; source?: string; reports?: number; targets?: number }[]
          | null;
        if (Array.isArray(rawList)) {
          dshieldTopIps = rawList
            .filter((item) => item && typeof item.source === "string" && IPV4_RE.test(item.source.trim()))
            .slice(0, 15)
            .map((item, idx) => ({
              rank: typeof item.rank === "number" ? item.rank : idx + 1,
              ip: item.source!.trim(),
              reports: Number(item.reports) || 0,
              targets: Number(item.targets) || 0,
            }));
        }
      }

      let phishing = EMPTY_LIVE_TELEMETRY.phishing;
      if (openPhishRes.status === "fulfilled" && openPhishRes.value.ok) {
        const lenHeader = Number(openPhishRes.value.headers.get("content-length") ?? 0);
        if (!lenHeader || lenHeader <= 2_000_000) {
          const text = (await openPhishRes.value.text()).slice(0, 2_000_000);
          phishing = parseOpenPhishFeed(text);
        }
      }

      let compromisedIps: string[] = [];
      if (etRes.status === "fulfilled" && etRes.value.ok) {
        const lenHeader = Number(etRes.value.headers.get("content-length") ?? 0);
        if (!lenHeader || lenHeader <= 2_000_000) {
          const text = (await etRes.value.text()).slice(0, 2_000_000);
          compromisedIps = parseCompromisedIps(text);
        }
      }

      const anyLive =
        dshieldTopIps.length > 0 || phishing.activeUrls > 0 || compromisedIps.length > 0;
      if (!anyLive && !infoconOk) {
        throw new Error("All telemetry sensor feeds unavailable");
      }

      return {
        infocon,
        dshieldTopIps,
        phishing,
        compromisedHostsCount: compromisedIps.length,
        compromisedSample: compromisedIps.slice(0, 200),
      };
    });
  });

  if (result.ok) cacheLife("feed");
  else cacheLife("minutes");
  return result;
}
