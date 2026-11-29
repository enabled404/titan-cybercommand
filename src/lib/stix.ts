import type { BotnetC2Node, Incident, Snapshot } from "@/lib/types";

function fnvHash(seed: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates a deterministic RFC-4122 v5-shaped UUID from an arbitrary namespace + value
 * synchronously across browser and server contexts so STIX 2.1 object IDs stay valid and repeatable.
 */
export function deterministicStixUuid(namespace: string, value: string): string {
  const input = `${namespace}:${value}`;
  const b = new Uint8Array(16);
  for (let word = 0; word < 4; word++) {
    const h = fnvHash(input, word + 1);
    b[word * 4] = (h >>> 24) & 0xff;
    b[word * 4 + 1] = (h >>> 16) & 0xff;
    b[word * 4 + 2] = (h >>> 8) & 0xff;
    b[word * 4 + 3] = h & 0xff;
  }
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;

  const hex = Array.from(b, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return deterministicStixUuid("ephemeral", `${Date.now()}-${Math.random()}`);
}

export function buildStix21Bundle(incident: Incident, timestamp = new Date().toISOString()) {
  const cleanDomain = incident.domain?.trim().toLowerCase().replace(/[^a-z0-9.-]/g, "") || "";
  const uniqueCves = Array.from(new Set(incident.cves.map((c) => c.trim().toUpperCase()).filter(Boolean)));
  return {
    type: "bundle",
    id: `bundle--${randomUuid()}`,
    spec_version: "2.1",
    objects: [
      {
        type: "incident",
        spec_version: "2.1",
        id: `incident--${deterministicStixUuid("incident", incident.id)}`,
        created: timestamp,
        modified: timestamp,
        name: `Cyber Incident: ${incident.victim}`,
        description: incident.title,
        labels: [incident.status, incident.type],
        confidence: incident.status === "confirmed" ? 95 : incident.status === "reported" ? 75 : 50,
      },
      ...(cleanDomain
        ? [
            {
              type: "indicator",
              spec_version: "2.1",
              id: `indicator--${deterministicStixUuid("indicator", cleanDomain)}`,
              created: timestamp,
              modified: timestamp,
              name: `Domain Indicator: ${cleanDomain}`,
              pattern: `[domain-name:value = '${cleanDomain}']`,
              pattern_type: "stix",
              valid_from: timestamp,
            },
          ]
        : []),
      ...(incident.actor?.trim()
        ? [
            {
              type: "threat-actor",
              spec_version: "2.1",
              id: `threat-actor--${deterministicStixUuid("threat-actor", incident.actor.trim())}`,
              created: timestamp,
              modified: timestamp,
              name: incident.actor.trim(),
              threat_actor_types: [
                incident.type === "espionage"
                  ? "nation-state"
                  : incident.type === "ransomware" || incident.type === "extortion"
                    ? "cybercrime-syndicate"
                    : "unknown",
              ],
            },
          ]
        : []),
      ...uniqueCves.map((cve) => ({
        type: "vulnerability",
        spec_version: "2.1",
        id: `vulnerability--${deterministicStixUuid("vulnerability", cve)}`,
        created: timestamp,
        modified: timestamp,
        name: cve,
        external_references: [
          {
            source_name: "cve",
            external_id: cve,
            url: `https://nvd.nist.gov/vuln/detail/${cve}`,
          },
        ],
      })),
    ],
  };
}

function toStixTimestamp(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const spaceMatch = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})(?:\s*UTC)?$/i.exec(trimmed);
  const candidate = spaceMatch
    ? `${spaceMatch[1]}T${spaceMatch[2]}Z`
    : /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00Z`
      : trimmed;
  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function clampPort(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 443;
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_RE = /^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}$/i;

function sanitizeIpLiteral(raw: string): string | null {
  const trimmed = raw.trim();
  if (IPV4_RE.test(trimmed)) return trimmed;
  if (trimmed.includes(":") && IPV6_RE.test(trimmed) && !/::.*::/.test(trimmed)) return trimmed.toLowerCase();
  return null;
}

function ipPatternFor(safeIp: string, port?: number): string {
  const addrType = safeIp.includes(":") ? "ipv6-addr" : "ipv4-addr";
  if (port !== undefined) {
    return `[${addrType}:value = '${safeIp}'] AND [network-traffic:dst_port = ${port}]`;
  }
  return `[${addrType}:value = '${safeIp}']`;
}

/**
 * Generates a spec-compliant STIX 2.1 bundle for a tracked Botnet / C2 beacon node.
 */
export function buildC2Stix21Bundle(node: BotnetC2Node, timestamp = new Date().toISOString()) {
  const ts = toStixTimestamp(timestamp, new Date().toISOString());
  const validFrom = toStixTimestamp(node.lastSeen, ts);
  const safeIp = sanitizeIpLiteral(node.ip) ?? "";
  const port = clampPort(node.port);
  const indicatorId = `indicator--${deterministicStixUuid("c2-indicator", `${safeIp}:${port}`)}`;
  const infraId = `infrastructure--${deterministicStixUuid("c2-infra", node.id)}`;
  const malwareId = `malware--${deterministicStixUuid("c2-malware", node.framework.toLowerCase())}`;

  const telemetryParts = [
    `Beacon: ${node.beaconType ?? "HTTPS"}`,
    node.uriPath ? `URI: ${node.uriPath}` : null,
    node.sleepTime !== undefined ? `Sleep: ${node.sleepTime}ms` : null,
    node.jitter !== undefined ? `Jitter: ${node.jitter}%` : null,
  ].filter(Boolean);

  return {
    type: "bundle",
    id: `bundle--${randomUuid()}`,
    spec_version: "2.1",
    objects: [
      {
        type: "indicator",
        spec_version: "2.1",
        id: indicatorId,
        created: ts,
        modified: ts,
        name: `C2 Endpoint: ${safeIp}:${port} (${node.framework})`,
        description: `Tracked ${node.framework} command-and-control server on ${node.asn ?? "unattributed ASN"} (${node.country === "XX" ? "Unattributed" : node.country}).`,
        indicator_types: ["malicious-activity", "command-and-control"],
        pattern: ipPatternFor(safeIp, port),
        pattern_type: "stix",
        valid_from: validFrom,
        confidence: node.status === "active" ? 85 : 55,
      },
      {
        type: "infrastructure",
        spec_version: "2.1",
        id: infraId,
        created: ts,
        modified: ts,
        name: `${node.framework} C2 (${safeIp})`,
        infrastructure_types: ["command-and-control"],
        description: telemetryParts.join(" | "),
      },
      {
        type: "malware",
        spec_version: "2.1",
        id: malwareId,
        created: ts,
        modified: ts,
        name: node.framework,
        is_family: true,
        malware_types: ["remote-access-trojan", "backdoor"],
      },
      {
        type: "relationship",
        spec_version: "2.1",
        id: `relationship--${deterministicStixUuid("c2-rel-indicates", `${indicatorId}:${infraId}`)}`,
        created: ts,
        modified: ts,
        relationship_type: "indicates",
        source_ref: indicatorId,
        target_ref: infraId,
      },
      {
        type: "relationship",
        spec_version: "2.1",
        id: `relationship--${deterministicStixUuid("c2-rel-hosts", `${infraId}:${malwareId}`)}`,
        created: ts,
        modified: ts,
        relationship_type: "hosts",
        source_ref: infraId,
        target_ref: malwareId,
      },
    ],
  };
}

/**
 * Generates a spec-compliant STIX 2.1 Threat Intelligence Report bundle from the live snapshot matrix.
 */
export function buildMatrixStix21Bundle(snapshot: Snapshot, timestamp = snapshot.generatedAt) {
  const ts = toStixTimestamp(timestamp, new Date().toISOString());
  const seenIds = new Set<string>();

  const c2Objects = (snapshot.botnetC2s ?? [])
    .slice(0, 15)
    .map((node) => {
      const safeIp = sanitizeIpLiteral(node.ip);
      if (!safeIp) return null;
      const port = clampPort(node.port);
      const id = `indicator--${deterministicStixUuid("matrix-c2", `${safeIp}:${port}`)}`;
      if (seenIds.has(id)) return null;
      seenIds.add(id);
      return {
        type: "indicator",
        spec_version: "2.1",
        id,
        created: ts,
        modified: ts,
        name: `C2 Beacon: ${safeIp}:${port} (${node.framework})`,
        indicator_types: ["command-and-control"],
        pattern: ipPatternFor(safeIp, port),
        pattern_type: "stix",
        valid_from: toStixTimestamp(node.lastSeen, ts),
      };
    })
    .filter((obj): obj is NonNullable<typeof obj> => obj !== null);

  const dshieldObjects = (snapshot.telemetry?.dshieldTopIps ?? [])
    .slice(0, 10)
    .map((entry) => {
      const safeIp = sanitizeIpLiteral(entry.ip);
      if (!safeIp) return null;
      const id = `indicator--${deterministicStixUuid("matrix-dshield", safeIp)}`;
      if (seenIds.has(id)) return null;
      seenIds.add(id);
      return {
        type: "indicator",
        spec_version: "2.1",
        id,
        created: ts,
        modified: ts,
        name: `SANS DShield Top Attacker #${entry.rank}: ${safeIp}`,
        description: `${entry.reports} reports across ${entry.targets} targets observed by SANS DShield sensors.`,
        indicator_types: ["malicious-activity"],
        pattern: ipPatternFor(safeIp),
        pattern_type: "stix",
        valid_from: ts,
      };
    })
    .filter((obj): obj is NonNullable<typeof obj> => obj !== null);

  const vulnObjects = snapshot.kev
    .slice(0, 15)
    .map((vuln) => {
      const id = `vulnerability--${deterministicStixUuid("matrix-vuln", vuln.cve)}`;
      if (seenIds.has(id)) return null;
      seenIds.add(id);
      return {
        type: "vulnerability",
        spec_version: "2.1",
        id,
        created: ts,
        modified: ts,
        name: vuln.cve,
        description: vuln.name,
        external_references: [
          {
            source_name: "cve",
            external_id: vuln.cve,
            url: `https://nvd.nist.gov/vuln/detail/${vuln.cve}`,
          },
        ],
      };
    })
    .filter((obj): obj is NonNullable<typeof obj> => obj !== null);

  const identityFallback =
    c2Objects.length === 0 && dshieldObjects.length === 0 && vulnObjects.length === 0
      ? [
          {
            type: "identity",
            spec_version: "2.1",
            id: `identity--${deterministicStixUuid("titan-identity", "titan-cybercommand")}`,
            created: ts,
            modified: ts,
            name: "Titan Cyber Command",
            identity_class: "system",
          },
        ]
      : [];

  const referencedObjects = [...c2Objects, ...dshieldObjects, ...vulnObjects, ...identityFallback];
  const objectRefs = referencedObjects.map((o) => o.id);

  const reportObject = {
    type: "report",
    spec_version: "2.1",
    id: `report--${deterministicStixUuid("matrix-report", ts)}`,
    created: ts,
    modified: ts,
    name: "Titan Cyber Command Global Threat Matrix",
    description: `Snapshot at ${ts}: ${snapshot.stats.incidents24h} 24h incidents, ${snapshot.stats.kevAdded30d} CISA KEV additions (30d), ${snapshot.botnetC2s?.length ?? 0} tracked C2 nodes, InfoCon ${snapshot.telemetry?.infocon ?? "green"}.`,
    report_types: ["threat-report"],
    published: ts,
    object_refs: objectRefs,
  };

  return {
    type: "bundle",
    id: `bundle--${randomUuid()}`,
    spec_version: "2.1",
    objects: [reportObject, ...referencedObjects],
  };
}
