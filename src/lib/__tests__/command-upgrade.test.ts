import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  clearSession: vi.fn(async () => undefined),
  exchangeCode: vi.fn(async () => null),
  getAccessToken: vi.fn(async () => null),
  getUserInfo: vi.fn(async () => null),
  setSession: vi.fn(async () => undefined),
}));

import { buildSolarTerminatorGeoJson, computeSubsolarPoint } from "@/lib/solar";
import { computeCyberPosture } from "@/lib/readiness";
import { defangUrl, parseCompromisedIps, parseOpenPhishFeed } from "@/lib/sources/telemetry";
import { inferCountryFromAsn, normalizeUtcTimestamp } from "@/lib/sources/botnets";
import { buildC2Stix21Bundle, buildMatrixStix21Bundle } from "@/lib/stix";
import { correlateReconIntel, deriveApexDomain, extractCaaPresent, fingerprintDnsProvider, isPublicIpv4, normalizeReconDomain } from "@/lib/recon";
import { isAuthorizedCron } from "@/lib/http/cron";
import { isAllowedOrigin } from "@/lib/http/origin";
import { requestLimits } from "@/lib/http/request-limits";
import { useSituation } from "@/stores/situation";
import type { BotnetC2Node, Snapshot } from "@/lib/types";

const STIX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function signedRingArea(ring: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

describe("Astronomical Solar Terminator", () => {
  it("computes realistic seasonal solar declination and noon longitude", () => {
    // Northern summer solstice at 12:00 UTC: sun near +23.4 deg lat, ~0 deg lon
    const june = computeSubsolarPoint(Date.UTC(2026, 5, 21, 12, 0, 0));
    expect(june.lat).toBeGreaterThan(22.5);
    expect(june.lat).toBeLessThan(24.0);
    expect(Math.abs(june.lon)).toBeLessThan(5);

    // Northern winter solstice at 12:00 UTC: sun near -23.4 deg lat
    const dec = computeSubsolarPoint(Date.UTC(2026, 11, 21, 12, 0, 0));
    expect(dec.lat).toBeLessThan(-22.5);
    expect(dec.lat).toBeGreaterThan(-24.0);
  });

  it("produces closed, finite GeoJSON polygons even near exact equinox", () => {
    const equinox = buildSolarTerminatorGeoJson(Date.UTC(2026, 2, 20, 14, 46, 0));
    const poly = equinox.nightPolygon.features[0];
    const line = equinox.terminatorLine.features[0];
    expect(poly.geometry.type).toBe("Polygon");
    const ring = poly.geometry.coordinates[0];
    expect(ring.length).toBeGreaterThan(50);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    for (const [lon, lat] of ring) {
      expect(Number.isFinite(lon)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
      expect(lon).toBeGreaterThanOrEqual(-180);
      expect(lon).toBeLessThanOrEqual(180);
      expect(lat).toBeGreaterThanOrEqual(-85);
      expect(lat).toBeLessThanOrEqual(85);
    }
    expect(line.geometry.coordinates.length).toBeGreaterThan(50);

    // Enforce consistent RFC 7946 counter-clockwise exterior ring winding and densified polar closure in both seasons
    for (const ts of [Date.UTC(2026, 5, 21, 12, 0, 0), Date.UTC(2026, 11, 21, 12, 0, 0)]) {
      const geo = buildSolarTerminatorGeoJson(ts);
      const r = geo.nightPolygon.features[0].geometry.coordinates[0] as [number, number][];
      expect(r.length).toBeGreaterThan(350); // Densified terminator + densified polar closure arc
      expect(signedRingArea(r)).toBeGreaterThan(0); // Counter-clockwise exterior ring
    }
  });
});

describe("Live OSINT Telemetry Parsers", () => {
  it("defangs live phishing URLs safely", () => {
    expect(defangUrl("https://evil.login.example.com/auth")).toBe("hxxps://evil[.]login[.]example[.]com/auth");
    expect(defangUrl("http://198.51.100.5/gate")).toBe("hxxp://198[.]51[.]100[.]5/gate");
  });

  it("parses OpenPhish feed, deduplicates domains, and extracts targeted brands", () => {
    const sample = [
      "https://login-microsoft-verify.badhost.test/o365",
      "https://login-microsoft-verify.badhost.test/second",
      "http://paypal-secure-check.phish.test/signin",
      "https://ledger-wallet-restore.web3bad.test/",
      "not-a-url-line",
      "",
    ].join("\n");
    const parsed = parseOpenPhishFeed(sample);
    expect(parsed.activeUrls).toBe(4);
    expect(parsed.uniqueDomains).toBe(3);
    expect(parsed.topBrands.map((b) => b.brand)).toContain("Microsoft");
    expect(parsed.topBrands.map((b) => b.brand)).toContain("PayPal");
    expect(parsed.topBrands.map((b) => b.brand)).toContain("Crypto / Web3");
    expect(parsed.samples[0].defangedUrl.startsWith("hxxps://")).toBe(true);
    expect(parsed.samples[0].defangedUrl).not.toContain("https://");
  });

  it("parses Emerging Threats compromised IPs while ignoring comments and invalid rows", () => {
    const raw = [
      "# comment header",
      "198.51.100.10",
      "198.51.100.10",
      "203.0.113.42",
      "999.999.1.1",
      "not-an-ip",
      "",
    ].join("\n");
    expect(parseCompromisedIps(raw)).toEqual(["198.51.100.10", "203.0.113.42"]);
  });
});

describe("Botnet ASN Country Inference & Timestamp Normalization", () => {
  it("infers accurate countries from common transit and cloud ASNs", () => {
    expect(inferCountryFromAsn("Shenzhen Tencent Computer Systems Company Limited")).toBe("CN");
    expect(inferCountryFromAsn("China Mobile Hong Kong Company Limited")).toBe("HK");
    expect(inferCountryFromAsn("VIETNAM POSTS AND TELECOMMUNICATIONS GROUP")).toBe("VN");
    expect(inferCountryFromAsn("HostPapa")).toBe("CA");
    expect(inferCountryFromAsn("Hetzner Online GmbH")).toBe("DE");
    expect(inferCountryFromAsn("OVH SAS")).toBe("FR");
    expect(inferCountryFromAsn("LeaseWeb Netherlands B.V.")).toBe("NL");
    expect(inferCountryFromAsn("JSC Selectel")).toBe("RU");
    expect(inferCountryFromAsn("DigitalOcean, LLC")).toBe("US");
    expect(inferCountryFromAsn("")).toBeUndefined();
    expect(inferCountryFromAsn("Obscure Regional ISP 12345")).toBeUndefined();
  });

  it("normalizes non-ISO upstream timestamps into strict RFC-3339 UTC", () => {
    expect(normalizeUtcTimestamp("2026-11-28 22:59:49 UTC")).toBe("2026-11-28T22:59:49.000Z");
    expect(normalizeUtcTimestamp("2026-11-28")).toBe("2026-11-28T00:00:00.000Z");
    expect(normalizeUtcTimestamp("2026-11-28T12:00:00Z")).toBe("2026-11-28T12:00:00.000Z");
    expect(normalizeUtcTimestamp("not-a-date", "2026-11-28T00:00:00.000Z")).toBe("2026-11-28T00:00:00.000Z");
  });
});

describe("Deterministic Cyber Readiness Engine", () => {
  it("computes DEFCON tiers consistently including SANS InfoCon escalation", () => {
    expect(computeCyberPosture(undefined).level).toBeNull();
    expect(
      computeCyberPosture({
        incidents24h: 1,
        kevAdded30d: 1,
        criticalCves72h: 0,
        outagesActive: 0,
        infoconStatus: "green",
      }).level,
    ).toBe(4);
    expect(
      computeCyberPosture({
        incidents24h: 2,
        kevAdded30d: 4,
        criticalCves72h: 1,
        outagesActive: 1,
        infoconStatus: "green",
      }).level,
    ).toBe(3);
    expect(
      computeCyberPosture({
        incidents24h: 8,
        kevAdded30d: 10,
        criticalCves72h: 5,
        outagesActive: 1,
        infoconStatus: "orange",
      }).level,
    ).toBe(2);
  });
});

describe("STIX 2.1 C2 & Matrix Bundles", () => {
  const sampleNode: BotnetC2Node = {
    id: "c2-cs-198-51-100-9-443",
    ip: "198.51.100.9",
    port: 443,
    framework: "Cobalt Strike Beacon",
    beaconType: "HTTPS",
    asn: "Hetzner Online GmbH",
    country: "DE",
    city: "Falkenstein",
    lat: 50.47,
    lon: 12.37,
    sleepTime: 10000,
    jitter: 20,
    lastSeen: "2026-11-28T12:00:00Z",
    status: "active",
    uriPath: "/api/v1/sync",
  };

  it("builds RFC-4122 valid STIX 2.1 bundles for tracked C2 nodes with RFC-3339 timestamps and full graph relationships", () => {
    const legacyTsNode: BotnetC2Node = { ...sampleNode, lastSeen: "2026-11-28 22:59:49 UTC" };
    const bundle = buildC2Stix21Bundle(legacyTsNode, "2026-11-28T12:00:00Z");
    expect(bundle.spec_version).toBe("2.1");
    expect(bundle.id).toMatch(new RegExp(`^bundle--${STIX_UUID.source.slice(1, -1)}$`));
    expect(bundle.objects).toHaveLength(5);
    for (const obj of bundle.objects) {
      const [prefix, uuid] = obj.id.split("--");
      expect(prefix).toBe(obj.type);
      expect(uuid).toMatch(STIX_UUID);
    }
    const indicator = bundle.objects[0] as { pattern: string; valid_from: string };
    expect(indicator.pattern).toBe("[ipv4-addr:value = '198.51.100.9'] AND [network-traffic:dst_port = 443]");
    expect(indicator.valid_from).toMatch(RFC3339_UTC);
    const relTypes = bundle.objects
      .filter((o) => o.type === "relationship")
      .map((o) => (o as { relationship_type: string }).relationship_type);
    expect(relTypes).toEqual(["indicates", "hosts"]);
  });

  it("builds spec-compliant STIX 2.1 report bundles for the Threat Matrix including DShield IoCs and empty-snapshot fallback", () => {
    const snapshot: Snapshot = {
      generatedAt: "2026-11-28T12:00:00Z",
      incidents: [],
      kev: [
        {
          cve: "CVE-2026-9999",
          vendor: "Acme",
          product: "Gateway",
          name: "Acme Gateway RCE",
          description: "Remote code execution",
          kev: true,
          ransomware: true,
          references: [],
        },
      ],
      trending: [],
      fresh: [],
      malware: [],
      outages: [],
      botnetC2s: [sampleNode, sampleNode],
      telemetry: {
        infocon: "green",
        dshieldTopIps: [{ rank: 1, ip: "203.0.113.7", reports: 1200, targets: 450 }],
        phishing: { activeUrls: 0, uniqueDomains: 0, topBrands: [], samples: [] },
        compromisedHostsCount: 0,
        compromisedSample: [],
      },
      stats: {
        incidents24h: 12,
        incidents7d: 48,
        confirmed7d: 18,
        claimed7d: 20,
        countries7d: 14,
        kevAdded30d: 9,
        criticalCves72h: 4,
        malware72h: 2,
        outagesActive: 1,
      },
      feeds: {},
    };
    const bundle = buildMatrixStix21Bundle(snapshot);
    expect(bundle.objects[0].type).toBe("report");
    const report = bundle.objects[0] as { object_refs: string[] };
    // Duplicate C2 node is deduplicated; 1 C2 + 1 DShield + 1 KEV = 3 refs
    expect(report.object_refs).toHaveLength(3);
    expect(bundle.objects).toHaveLength(4);

    // Empty snapshot still satisfies STIX 2.1 report.object_refs minItems >= 1
    const emptyBundle = buildMatrixStix21Bundle({ ...snapshot, kev: [], botnetC2s: [], telemetry: undefined });
    const emptyReport = emptyBundle.objects[0] as { object_refs: string[] };
    expect(emptyReport.object_refs.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Recon Hardening & Passive DNS Fingerprinting", () => {
  it("blocks internal, loopback, and reserved TLDs and rejects private IPv4 ranges", () => {
    expect(normalizeReconDomain("router.local")).toBeNull();
    expect(normalizeReconDomain("metadata.google.internal")).toBeNull();
    expect(normalizeReconDomain("app.localhost")).toBeNull();
    expect(normalizeReconDomain("printer.lan")).toBeNull();
    expect(normalizeReconDomain("1.0.0.127.in-addr.arpa")).toBeNull();
    expect(normalizeReconDomain("intranet.corp")).toBeNull();
    expect(normalizeReconDomain("service.onion")).toBeNull();
    expect(normalizeReconDomain("staging.test")).toBeNull();
    expect(normalizeReconDomain("cloudflare.com")).toBe("cloudflare.com");

    expect(isPublicIpv4("192.168.1.1")).toBe(false);
    expect(isPublicIpv4("10.0.0.5")).toBe(false);
    expect(isPublicIpv4("172.16.0.1")).toBe(false);
    expect(isPublicIpv4("127.0.0.1")).toBe(false);
    expect(isPublicIpv4("169.254.169.254")).toBe(false);
    expect(isPublicIpv4("100.64.0.1")).toBe(false);
    expect(isPublicIpv4("0.0.0.0")).toBe(false);
    expect(isPublicIpv4("224.0.0.1")).toBe(false);
    expect(isPublicIpv4("1.1.1.1")).toBe(true);
    expect(isPublicIpv4("8.8.8.8")).toBe(true);
  });

  it("fingerprints major DNS providers and detects text and wire-format CAA records", () => {
    expect(fingerprintDnsProvider(["aria.ns.cloudflare.com."])).toBe("Cloudflare DNS");
    expect(fingerprintDnsProvider(["ns-123.awsdns-45.org"])).toBe("AWS Route 53");
    expect(fingerprintDnsProvider(["ns1-01.azure-dns.com"])).toBe("Azure DNS");
    expect(fingerprintDnsProvider(["ns1.custom-selfhosted.invalid"])).toBeNull();

    expect(extractCaaPresent(['0 issue "letsencrypt.org"'])).toBe(true);
    expect(extractCaaPresent(['0 issuewild ";"'])).toBe(true);
    expect(extractCaaPresent(["\\# 19 000569737375656c657473656e6372797074"])).toBe(true);
    expect(extractCaaPresent([])).toBe(false);
  });
});

describe("API Endpoint Hardening & Store State", () => {
  it("rejects non-string target, malformed JSON, and oversized payloads on /api/track", async () => {
    const { POST } = await import("@/app/api/track/route");

    const badType = await POST(
      new Request("http://localhost:3000/api/track", {
        method: "POST",
        body: JSON.stringify({ event: "share", target: 12345 }),
      }),
    );
    expect(badType.status).toBe(400);

    const badJson = await POST(new Request("http://localhost:3000/api/track", { method: "POST", body: "{" }));
    expect(badJson.status).toBe(400);

    const oversized = await POST(
      new Request("http://localhost:3000/api/track", { method: "POST", body: "a".repeat(5_000) }),
    );
    expect(oversized.status).toBe(413);

    const valid = await POST(
      new Request("http://localhost:3000/api/track", {
        method: "POST",
        body: JSON.stringify({ event: "share", target: "incident-1" }),
      }),
    );
    expect(valid.status).toBe(200);
    expect(valid.headers.get("Cache-Control")).toBe("no-store");
  });

  it("enforces Clear-Site-Data on logout and bounded validation on /api/auth/token", async () => {
    const logout = await import("@/app/api/auth/logout/route");
    const logoutRes = await logout.POST();
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("Clear-Site-Data")).toContain('"cookies"');
    expect(logoutRes.headers.get("Cache-Control")).toBe("no-store");

    const token = await import("@/app/api/auth/token/route");
    const badToken = await token.POST(
      new Request("http://localhost:3000/api/auth/token", {
        method: "POST",
        body: JSON.stringify({ code: 123, verifier: null }),
      }),
    );
    expect(badToken.status).toBe(400);
  });

  it("rate limits /api/track and toggles solar terminator cleanly in situation store", () => {
    const limits = requestLimits("/api/track", "POST", "198.51.100.1");
    expect(limits.some((l) => l.key.startsWith("track-burst:"))).toBe(true);
    expect(limits.some((l) => l.key.startsWith("track-hour:"))).toBe(true);

    const initial = useSituation.getState().layers.terminator;
    useSituation.getState().toggleLayer("terminator");
    expect(useSituation.getState().layers.terminator).toBe(!initial);
    useSituation.getState().toggleLayer("terminator");
    expect(useSituation.getState().layers.terminator).toBe(initial);

    useSituation.getState().selectActor("LockBit");
    useSituation.getState().selectC2("c2-test-1");
    expect(useSituation.getState().selectedC2Id).toBe("c2-test-1");
    expect(useSituation.getState().selectedActor).toBeNull();
    useSituation.getState().selectC2(null);
    expect(useSituation.getState().selectedC2Id).toBeNull();
  });

  it("rejects internal domains on /api/logo and enforces VT key fallback + parsing in recon-vt", async () => {
    const logo = await import("@/app/api/logo/route");
    const badLogo = await logo.GET(new Request("http://localhost:3000/api/logo?d=router.local"));
    expect(badLogo.status).toBe(400);

    const prevKey = process.env.VIRUSTOTAL_API_KEY;
    delete process.env.VIRUSTOTAL_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const vt = await import("@/lib/recon-vt");
      expect(await vt.getCachedVirusTotalDomain("cloudflare.com")).toBeNull();

      process.env.VIRUSTOTAL_API_KEY = "test-vt-key";
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              attributes: {
                reputation: 42,
                last_analysis_stats: { malicious: 0, suspicious: 1, harmless: 74, undetected: 18 },
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const stats = await vt.getCachedVirusTotalDomain("cloudflare.com");
      expect(stats).toEqual({
        malicious: 0,
        suspicious: 1,
        harmless: 74,
        undetected: 18,
        reputation: 42,
        reportUrl: "https://www.virustotal.com/gui/domain/cloudflare.com",
      });
    } finally {
      fetchSpy.mockRestore();
      if (prevKey !== undefined) process.env.VIRUSTOTAL_API_KEY = prevKey;
      else delete process.env.VIRUSTOTAL_API_KEY;
    }
  });

  it("treats shared hosting public suffixes and extended ccTLDs as independent origins without leaking platform CVEs", () => {
    expect(deriveApexDomain("asteriod-v7.github.io")).toBe("asteriod-v7.github.io");
    expect(deriveApexDomain("ads-6mgu.vercel.app")).toBe("ads-6mgu.vercel.app");
    expect(deriveApexDomain("phish.pages.dev")).toBe("phish.pages.dev");
    expect(deriveApexDomain("sub.tenant.workers.dev")).toBe("tenant.workers.dev");
    expect(deriveApexDomain("portal.bank.co.in")).toBe("bank.co.in");

    const snap: Snapshot = {
      generatedAt: "2026-11-29T00:00:00Z",
      incidents: [],
      kev: [
        {
          cve: "CVE-2026-1234",
          vendor: "GitHub",
          product: "Enterprise Server",
          name: "GitHub Enterprise RCE",
          description: "RCE",
          kev: true,
          ransomware: false,
          references: [],
        },
      ],
      trending: [],
      fresh: [],
      malware: [],
      outages: [],
      stats: {
        incidents24h: 0,
        incidents7d: 0,
        confirmed7d: 0,
        claimed7d: 0,
        countries7d: 0,
        kevAdded30d: 1,
        criticalCves72h: 0,
        malware72h: 0,
        outagesActive: 0,
      },
      feeds: {},
    };
    const corr = correlateReconIntel("phishing-demo.github.io", snap);
    expect(corr.cves).toEqual([]);
    expect(corr.incidents).toEqual([]);
  });

  it("enforces constant-time CRON_SECRET verification and blocks cross-site CSRF on mutable endpoints", async () => {
    const prevCron = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "super-secret-cron-token-12345";
    try {
      expect(
        isAuthorizedCron(new Request("http://localhost:3000/api/cron/brief", { headers: { Authorization: "Bearer super-secret-cron-token-12345" } })),
      ).toBe(true);
      expect(
        isAuthorizedCron(new Request("http://localhost:3000/api/cron/brief", { headers: { Authorization: "Bearer wrong" } })),
      ).toBe(false);
      expect(isAuthorizedCron(new Request("http://localhost:3000/api/cron/brief"))).toBe(false);
    } finally {
      if (prevCron !== undefined) process.env.CRON_SECRET = prevCron;
      else delete process.env.CRON_SECRET;
    }

    expect(
      isAllowedOrigin(new Request("http://localhost:3000/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example" } })),
    ).toBe(false);
    expect(
      isAllowedOrigin(new Request("http://localhost:3000/api/auth/logout", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } })),
    ).toBe(false);
    expect(
      isAllowedOrigin(new Request("http://localhost:3000/api/auth/logout", { method: "POST", headers: { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin" } })),
    ).toBe(true);

    const logout = await import("@/app/api/auth/logout/route");
    const csrfLogout = await logout.POST(
      new Request("http://localhost:3000/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example" } }),
    );
    expect(csrfLogout.status).toBe(403);
    expect(csrfLogout.headers.get("Clear-Site-Data")).toBeNull();

    const track = await import("@/app/api/track/route");
    const csrfTrack = await track.POST(
      new Request("http://localhost:3000/api/track", {
        method: "POST",
        headers: { "Sec-Fetch-Site": "cross-site" },
        body: JSON.stringify({ event: "share" }),
      }),
    );
    expect(csrfTrack.status).toBe(403);
  });

  it("handles IPv6 C2 nodes and skips malformed blank IPs in STIX 2.1 matrix bundles", () => {
    const ipv6Node: BotnetC2Node = {
      id: "c2-v6-1",
      ip: "2001:db8::42",
      port: 8443,
      framework: "Cobalt Strike Beacon",
      asn: "Example Transit",
      country: "DE",
      lat: 52.5,
      lon: 13.4,
      lastSeen: "2026-11-29T00:00:00Z",
      status: "active",
    };
    const v6Bundle = buildC2Stix21Bundle(ipv6Node, "2026-11-29T00:00:00Z");
    const indicator = v6Bundle.objects[0] as { pattern: string };
    expect(indicator.pattern).toBe("[ipv6-addr:value = '2001:db8::42'] AND [network-traffic:dst_port = 8443]");

    const malformedNode: BotnetC2Node = { ...ipv6Node, id: "c2-bad", ip: "!!!invalid!!!" };
    const snap: Snapshot = {
      generatedAt: "2026-11-29T00:00:00Z",
      incidents: [],
      kev: [],
      trending: [],
      fresh: [],
      malware: [],
      outages: [],
      botnetC2s: [malformedNode],
      stats: {
        incidents24h: 0,
        incidents7d: 0,
        confirmed7d: 0,
        claimed7d: 0,
        countries7d: 0,
        kevAdded30d: 0,
        criticalCves72h: 0,
        malware72h: 0,
        outagesActive: 0,
      },
      feeds: {},
    };
    const matrixBundle = buildMatrixStix21Bundle(snap);
    // Malformed C2 indicator is skipped; falls back to identity object
    expect(matrixBundle.objects.some((o) => o.type === "indicator")).toBe(false);
    expect(matrixBundle.objects.some((o) => o.type === "identity")).toBe(true);
  });

  it("blocks bulk AI/SEO scrapers on dynamic dossier routes in proxy while allowing browsers and search engines", async () => {
    const { NextRequest } = await import("next/server");
    const { proxy } = await import("@/proxy");

    const blockedMeta = await proxy(
      new NextRequest("http://localhost:3000/cve/CVE-2026-149358", {
        headers: { "user-agent": "meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)" },
      }),
    );
    expect(blockedMeta.status).toBe(403);

    const blockedGpt = await proxy(
      new NextRequest("http://localhost:3000/incident/lockton-2026-12", {
        headers: { "user-agent": "Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.2)" },
      }),
    );
    expect(blockedGpt.status).toBe(403);

    const allowedBrowser = await proxy(
      new NextRequest("http://localhost:3000/cve/CVE-2026-149358", {
        headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0 Safari/537.36" },
      }),
    );
    expect(allowedBrowser.status).toBe(200);

    const allowedGoogle = await proxy(
      new NextRequest("http://localhost:3000/country/US", {
        headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
      }),
    );
    expect(allowedGoogle.status).toBe(200);
  });
});
