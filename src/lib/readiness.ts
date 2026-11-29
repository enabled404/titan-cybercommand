import type { InfoConLevel, Snapshot } from "@/lib/types";

export type PostureStats = Pick<
  Snapshot["stats"],
  "incidents24h" | "kevAdded30d" | "criticalCves72h" | "outagesActive" | "infoconStatus"
>;

export interface CyberPosture {
  level: 2 | 3 | 4 | null;
  pillLabel: string;
  tag: string;
  title: string;
  statusBadge: string;
  tone: string;
  dotBg: string;
  badgeBg: string;
  hoverClass: string;
  borderTone: string;
  summary: string;
  infocon: InfoConLevel | null;
}

/**
 * Single deterministic readiness computation shared across TopBar DEFCON badge
 * and Global Threat Matrix. Never fabricates alert levels.
 */
export function computeCyberPosture(stats?: PostureStats): CyberPosture {
  if (!stats) {
    return {
      level: null,
      pillLabel: "POSTURE",
      tag: "MONITOR",
      title: "CYBER TELEMETRY MONITOR",
      statusBadge: "FEED ACTIVE",
      tone: "text-cyan-400",
      dotBg: "bg-cyan-400",
      badgeBg: "bg-cyan-500/20 text-cyan-300",
      hoverClass: "hover:bg-cyan-500/15 hover:text-cyan-200",
      borderTone: "border-cyan-500/30",
      summary: "Open the Situation Map for live readiness calculations from active incidents, CISA KEV additions, SANS InfoCon, and network outages.",
      infocon: null,
    };
  }

  const infocon = stats.infoconStatus ?? null;
  const infoconWeight = infocon === "red" ? 4 : infocon === "orange" ? 3 : infocon === "yellow" ? 2 : 0;

  const score =
    infoconWeight +
    stats.outagesActive * 2 +
    (stats.kevAdded30d >= 8 ? 2 : stats.kevAdded30d >= 3 ? 1 : 0) +
    (stats.criticalCves72h >= 4 ? 2 : stats.criticalCves72h >= 1 ? 1 : 0) +
    (stats.incidents24h >= 6 ? 1 : 0);

  if (score >= 5) {
    return {
      level: 2,
      pillLabel: "DEFCON 2",
      tag: "ESCALATED",
      title: "CYBER DEFCON 2",
      statusBadge: "ACTIVE SEVERE",
      tone: "text-confirmed",
      dotBg: "bg-confirmed",
      badgeBg: "bg-confirmed/20 text-confirmed",
      hoverClass: "hover:bg-confirmed/15 hover:text-red-300",
      borderTone: "border-confirmed/35",
      summary: "Elevated global cyber incident velocity, active network disruptions, and weaponized KEV disclosures in the current snapshot.",
      infocon,
    };
  }

  if (score >= 3) {
    return {
      level: 3,
      pillLabel: "DEFCON 3",
      tag: "ELEVATED",
      title: "CYBER DEFCON 3",
      statusBadge: "HEIGHTENED",
      tone: "text-reported",
      dotBg: "bg-reported",
      badgeBg: "bg-amber-500/20 text-amber-300",
      hoverClass: "hover:bg-amber-500/15 hover:text-amber-200",
      borderTone: "border-amber-500/35",
      summary: "Moderate incident velocity and exploited vulnerability disclosures tracked in the active telemetry snapshot.",
      infocon,
    };
  }

  return {
    level: 4,
    pillLabel: "DEFCON 4",
    tag: "GUARDED",
    title: "CYBER DEFCON 4",
    statusBadge: "NOMINAL",
    tone: "text-cyan-400",
    dotBg: "bg-cyan-400",
    badgeBg: "bg-cyan-500/20 text-cyan-300",
    hoverClass: "hover:bg-cyan-500/15 hover:text-cyan-200",
    borderTone: "border-cyan-500/35",
    summary: "Baseline threat feed polling active across sourced disclosures, CISA KEV advisories, SANS ISC sensors, and subsea telemetry.",
    infocon,
  };
}
