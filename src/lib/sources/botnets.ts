import "server-only";

import { isIP } from "node:net";
import { cacheLife } from "next/cache";

import seedC2Nodes from "@/data/seed-c2-nodes.json";
import { type Fetched, settle, unwrap } from "@/lib/fetched";
import { countryPoint } from "@/lib/geo";
import { withLastGood } from "@/lib/sources/last-good";
import type { BotnetC2Node } from "@/lib/types";

const C2_FEED_URL = "https://raw.githubusercontent.com/drb-ra/C2IntelFeeds/master/C2_configs/cobaltstrike-30day.json";
const FEODO_FEED_URL = "https://feodotracker.abuse.ch/downloads/ipblocklist.json";
const UA = "TitanCyberCommand/1.0 (+https://github.com/enabled404/titan-cybercommand)";

interface CobaltStrikeRaw {
  preview?: boolean;
  offset?: number;
  result?: {
    ip?: string;
    Port?: string | number;
    BeaconType?: string;
    ASN?: string | string[];
    SleepTime?: string | number;
    Jitter?: string | number;
    FirstSeen?: string;
    LastSeen?: string;
    HttpPostUri?: string;
    C2Server?: string;
  };
}

interface FeodoRaw {
  ip_address: string;
  port: number;
  status: string;
  as_name?: string;
  country?: string;
  malware?: string;
  first_seen?: string;
  last_online?: string;
}

const ASN_COUNTRY_PATTERNS: [RegExp, string][] = [
  [/hkbn|pccw|hong\s*kong|hkt\b/i, "HK"],
  [/chunghwa|hinet|taiwan/i, "TW"],
  [/tencent|alibaba|aliyun|huawei|chinanet|china\s*(?:unicom|mobile|telecom)|baidu|hangzhou|shenzhen|beijing|guangzhou|shanghai/i, "CN"],
  [/vietnam|vnpt|viettel|fpt\s*telecom/i, "VN"],
  [/telkom\s*indonesia|indosat|biznet|indonesia/i, "ID"],
  [/hetzner|deutsche\s*telekom|strato|ionos|1&1|contabo|netcup|myloc|germany/i, "DE"],
  [/ovh|scaleway|online\s*s\.a\.s|free\s*sas|iliad|orange\s*s\.a|france/i, "FR"],
  [/leaseweb|worldstream|transip|serverius|nforce|kpn|hostkey|netherlands/i, "NL"],
  [/rostelecom|selectel|reg\.ru|mts|megafon|beeline|vk\s*company|yandex|aeza|firstbyte|moscow|russia/i, "RU"],
  [/kyivstar|ukrtelecom|datacenter\s*ukraine|colocall|ukraine/i, "UA"],
  [/singtel|equinix\s*asia|singapore/i, "SG"],
  [/sakura|ntt|softbank|kddi|gmo\s*internet|conoha|japan/i, "JP"],
  [/korea\s*telecom|sk\s*broadband|lg\s*uplus|naver|kakao|korea/i, "KR"],
  [/bharti|reliance\s*jio|tata|bsnl|india/i, "IN"],
  [/british\s*telecom|virgin\s*media|mythic\s*beasts|ukfast|london|united\s*kingdom/i, "GB"],
  [/telstra|optus|vocus|australia/i, "AU"],
  [/claro|vivo|telefonica\s*brasil|locaweb|brazil/i, "BR"],
  [/bell\s*canada|rogers|telus|videotron|hostpapa|canada/i, "CA"],
  [/telmex|totalplay|mexico/i, "MX"],
  [/turk\s*telekom|turkcell|radore|turkey/i, "TR"],
  [/infomaniak|swisscom|proton|switzerland/i, "CH"],
  [/bahnhof|telia|gleSYS|sweden/i, "SE"],
  [/home\.pl|nazwa|orange\s*polska|poland/i, "PL"],
  [/telefonica\s*de\s*espana|spain/i, "ES"],
  [/telecom\s*italia|aruba\s*s\.p\.a|italy/i, "IT"],
  [/rcs\s*&\s*rds|digi\s*romania|m247|romania/i, "RO"],
  [/bulgaria|a1\s*bulgaria/i, "BG"],
  [/etisalat|du\s*telecom|united\s*arab\s*emirates|dubai/i, "AE"],
  [/bezeq|partner\s*communications|israel/i, "IL"],
  [/mtn|vodacom|liquid\s*telecom|south\s*africa/i, "ZA"],
  [/tot\s*public|true\s*internet|thailand/i, "TH"],
  [/telekom\s*malaysia|malaysia/i, "MY"],
  [/pldt|globe\s*telecom|philippines/i, "PH"],
  [/digitalocean|amazon|aws|google|microsoft|cloudflare|linode|akamai|vultr|choopa|oracle|fastly|comcast|verizon|at&t|cogent|hurricane|rackspace|godaddy/i, "US"],
];

export function inferCountryFromAsn(asn?: string): string | undefined {
  if (!asn) return undefined;
  for (const [pattern, iso] of ASN_COUNTRY_PATTERNS) {
    if (pattern.test(asn)) return iso;
  }
  return undefined;
}

/**
 * Normalizes upstream C2 timestamps (e.g. "2026-11-28 22:59:49 UTC" or "2026-11-28")
 * into strict RFC-3339 / ISO-8601 UTC format safe across Safari, Firefox, and STIX 2.1.
 */
export function normalizeUtcTimestamp(raw?: string, fallback = new Date().toISOString()): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  // Already ISO-8601 with T and timezone
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
  }
  // Space-separated UTC format: "YYYY-MM-DD HH:MM:SS" with optional " UTC"
  const spaceMatch = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})(?:\s*UTC)?$/i.exec(trimmed);
  if (spaceMatch) {
    const iso = `${spaceMatch[1]}T${spaceMatch[2]}Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
  }
  // Date-only format: "YYYY-MM-DD"
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const iso = `${trimmed}T00:00:00Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function parseOptionalInt(raw: string | number | undefined): number | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : undefined;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function deterministicJitter(ip: string): { dLat: number; dLon: number } {
  let h = 2166136261;
  for (let i = 0; i < ip.length; i++) {
    h ^= ip.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = ((h >>> 0) % 1000) / 1000 - 0.5;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000 - 0.5;
  return { dLat: Number((a * 2.4).toFixed(3)), dLon: Number((b * 3.2).toFixed(3)) };
}

/**
 * Fetch and return active botnet command and control (C2) server infrastructure.
 * Aggregates live Cobalt Strike beacons and Feodo Tracker botnet nodes.
 */
export async function getBotnetC2s(): Promise<BotnetC2Node[]> {
  return unwrap(await getBotnetC2sFetched());
}

export async function getBotnetC2sFetched(): Promise<Fetched<BotnetC2Node[]>> {
  "use cache: remote";
  const result = await settle(async () => {
    return withLastGood("botnet-c2", async () => {
      const nodes: BotnetC2Node[] = [];
      const seenIds = new Set<string>();
      const nowIso = new Date().toISOString();

      try {
        const csRes = await fetch(C2_FEED_URL, {
          headers: { "User-Agent": UA },
          signal: AbortSignal.timeout(8_000),
        });

        if (csRes.ok) {
          const text = await csRes.text();
          const lines = text.split("\n").filter((line) => line.trim().length > 0);
          const parsed: CobaltStrikeRaw[] = [];

          for (const line of lines) {
            try {
              parsed.push(JSON.parse(line));
            } catch {
              // Ignore malformed JSON lines
            }
          }

          // Sort by LastSeen descending
          parsed.sort((a, b) => (b.result?.LastSeen ?? "").localeCompare(a.result?.LastSeen ?? ""));

          // Map the top recent Cobalt Strike beacons
          const seedMap = new Map((seedC2Nodes as BotnetC2Node[]).map((node) => [node.ip, node]));

          for (const item of parsed.slice(0, 60)) {
            if (nodes.length >= 45) break;
            const r = item.result;
            const ip = typeof r?.ip === "string" ? r.ip.trim() : "";
            if (!ip || isIP(ip) === 0) continue;

            const existing = seedMap.get(ip);
            const rawPort = parseOptionalInt(r?.Port);
            const port = rawPort && rawPort >= 1 && rawPort <= 65535 ? rawPort : 443;
            const id = `c2-cs-${ip.replace(/[^0-9a-fA-F]+/g, "-")}-${port}`;
            if (seenIds.has(id)) continue;
            seenIds.add(id);

            const sleepTime = parseOptionalInt(r?.SleepTime) ?? existing?.sleepTime;
            const jitter = parseOptionalInt(r?.Jitter) ?? existing?.jitter;
            const asnRaw = Array.isArray(r?.ASN) ? r.ASN[0] : r?.ASN;
            const cleanUri = typeof r?.HttpPostUri === "string" && r.HttpPostUri.trim() && r.HttpPostUri.trim().toLowerCase() !== "not found"
              ? r.HttpPostUri.trim()
              : existing?.uriPath;

            const inferred = existing?.country || inferCountryFromAsn(asnRaw);
            const country = inferred || "XX";
            const point = inferred ? countryPoint(inferred) : undefined;
            const offset = existing ? { dLat: 0, dLon: 0 } : deterministicJitter(ip);

            nodes.push({
              id,
              ip,
              port,
              framework: "Cobalt Strike Beacon",
              beaconType: r?.BeaconType || existing?.beaconType || "HTTPS",
              asn: existing?.asn || asnRaw || "Unattributed Autonomous System",
              country,
              city: existing?.city || (inferred ? "Transit Node" : "Unattributed"),
              lat: existing?.lat !== undefined ? existing.lat : point ? Math.max(-80, Math.min(80, point.lat + offset.dLat)) : 0,
              lon: existing?.lon !== undefined ? existing.lon : point ? Math.max(-179, Math.min(179, point.lon + offset.dLon)) : 0,
              sleepTime,
              jitter,
              lastSeen: normalizeUtcTimestamp(r?.LastSeen, nowIso),
              status: "active",
              uriPath: cleanUri,
            });
          }
        }
      } catch {
        // Fall back gracefully to seed nodes if upstream fails
      }

      // Add Feodo tracker live botnet nodes (QakBot, Emotet, Dridex)
      try {
        const feodoRes = await fetch(FEODO_FEED_URL, {
          headers: { "User-Agent": UA },
          signal: AbortSignal.timeout(6_000),
        });

        if (feodoRes.ok) {
          const list = (await feodoRes.json()) as FeodoRaw[];
          for (const item of list.slice(0, 20)) {
            const ip = typeof item?.ip_address === "string" ? item.ip_address.trim() : "";
            if (!ip || isIP(ip) === 0) continue;
            const port = item.port >= 1 && item.port <= 65535 ? Math.round(item.port) : 443;
            const id = `c2-feodo-${ip.replace(/[^0-9a-fA-F]+/g, "-")}-${port}`;
            if (seenIds.has(id)) continue;
            const inferred = item.country || inferCountryFromAsn(item.as_name);
            const point = inferred ? countryPoint(inferred) : undefined;
            if (!point || !inferred) continue;
            seenIds.add(id);
            const offset = deterministicJitter(ip);

            nodes.push({
              id,
              ip,
              port,
              framework: item.malware || "Feodo Botnet C2",
              beaconType: "TCP / HTTPS",
              asn: item.as_name || "Unattributed Autonomous System",
              country: inferred,
              city: "Relay Node",
              lat: Math.max(-80, Math.min(80, point.lat + offset.dLat)),
              lon: Math.max(-179, Math.min(179, point.lon + offset.dLon)),
              lastSeen: normalizeUtcTimestamp(item.last_online || item.first_seen, nowIso),
              status: item.status === "online" ? "active" : "dormant",
            });
          }
        }
      } catch {
        // Feodo is optional; continue if down
      }

      // If network failed completely or returned nothing, return verified seed nodes
      if (nodes.length === 0) {
        return seedC2Nodes as BotnetC2Node[];
      }

      return nodes;
    });
  });

  if (result.ok) cacheLife("feed");
  else cacheLife("minutes");
  return result;
}
