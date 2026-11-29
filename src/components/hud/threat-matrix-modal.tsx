"use client";

import { useMemo, useState } from "react";
import {
  ArrowSquareOut,
  ArrowUpRight,
  Broadcast,
  CaretDown,
  CaretUp,
  ChartBar,
  Copy,
  Crosshair,
  Export,
  Fish,
  Globe,
  Pulse,
  Radioactive,
  ShieldWarning,
  Skull,
  X,
} from "@phosphor-icons/react";
import { toast } from "sonner";

import { TacticalDialog } from "@/components/ui/tactical-dialog";
import { Segmented } from "@/components/kit/segmented";
import { soundEngine } from "@/lib/audio/sound-engine";
import { countryName } from "@/lib/countries";
import { shortDate } from "@/lib/format";
import { computeCyberPosture } from "@/lib/readiness";
import { buildMatrixStix21Bundle } from "@/lib/stix";
import type { BotnetC2Node, Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSituation } from "@/stores/situation";

type MatrixTab = "overview" | "countries" | "c2nodes" | "telemetry" | "adversaries";
type CountrySortKey = "name" | "total" | "confirmed" | "sharePct";
type SortDirection = "ascending" | "descending";

const TEXT_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const NEXUS_DEFINITIONS = [
  {
    nexus: "Russian Federation Nexus",
    code: "RU",
    threatActors: ["LockBit", "Qilin", "Akira", "APT28 (Fancy Bear)", "Sandworm"],
    matchers: ["lockbit", "qilin", "akira", "apt28", "apt29", "fancy bear", "sandworm", "blackcat", "alphv", "play", "medusa", "rhysida", "black basta", "clop", "bianlian"],
    motives: "Financially motivated ransomware operations and state cyber disruption",
    accent: "text-red-400 border-red-500/30 bg-red-950/20",
  },
  {
    nexus: "People's Republic of China Nexus",
    code: "CN",
    threatActors: ["Volt Typhoon", "Salt Typhoon", "Flax Typhoon", "APT41"],
    matchers: ["typhoon", "volt", "salt", "flax", "apt41", "apt40", "apt31", "mustang panda", "chimera", "chinese", "china"],
    motives: "Critical infrastructure prepositioning and strategic espionage",
    accent: "text-amber-400 border-amber-500/30 bg-amber-950/20",
  },
  {
    nexus: "DPRK (North Korea) Nexus",
    code: "KP",
    threatActors: ["Lazarus Group", "Kimsuky", "Andariel"],
    matchers: ["lazarus", "kimsuky", "andariel", "bluenoroff", "dprk", "north korea"],
    motives: "Cryptocurrency theft operations and defense intelligence collection",
    accent: "text-purple-400 border-purple-500/30 bg-purple-950/20",
  },
  {
    nexus: "Islamic Republic of Iran Nexus",
    code: "IR",
    threatActors: ["OilRig (APT34)", "MuddyWater", "Cotton Sandstorm"],
    matchers: ["oilrig", "apt34", "apt33", "muddywater", "kitten", "sandstorm", "iran"],
    motives: "Regional cyber sabotage and retaliatory disruption campaigns",
    accent: "text-cyan-400 border-cyan-500/30 bg-cyan-950/20",
  },
] as const;

interface ThreatMatrixModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: Snapshot;
}

export function ThreatMatrixModal({ open, onClose, snapshot }: ThreatMatrixModalProps) {
  const [tab, setTab] = useState<MatrixTab>("overview");
  const [sortKey, setSortKey] = useState<CountrySortKey>("total");
  const [sortDir, setSortDir] = useState<SortDirection>("descending");
  const [sortAnnouncement, setSortAnnouncement] = useState("");
  const setCountry = useSituation((s) => s.setCountry);
  const selectActor = useSituation((s) => s.selectActor);
  const selectC2 = useSituation((s) => s.selectC2);

  const incidents = snapshot.incidents;
  const botnetC2s = useMemo(() => snapshot.botnetC2s ?? [], [snapshot.botnetC2s]);
  const darkWebStats = snapshot.darkWebStats;
  const telemetry = snapshot.telemetry;
  const posture = useMemo(() => computeCyberPosture(snapshot.stats), [snapshot.stats]);
  const hourlyVelocity = (snapshot.stats.incidents24h / 24).toFixed(1);
  const updatedUtc = `${snapshot.generatedAt.slice(11, 16)} UTC`;

  // Compute Country Attack Leaderboard
  const countryLeaderboardBase = useMemo(() => {
    const counts = new Map<string, { total: number; confirmed: number; claimed: number; sectors: Map<string, number> }>();

    for (const inc of incidents) {
      const code = inc.country || "UNKNOWN";
      const existing = counts.get(code) ?? { total: 0, confirmed: 0, claimed: 0, sectors: new Map() };
      existing.total += 1;
      if (inc.status === "confirmed") existing.confirmed += 1;
      if (inc.status === "claimed") existing.claimed += 1;
      if (inc.sector) {
        existing.sectors.set(inc.sector, (existing.sectors.get(inc.sector) ?? 0) + 1);
      }
      counts.set(code, existing);
    }

    const totalAll = incidents.length || 1;
    return [...counts.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 15)
      .map(([code, data]) => {
        const topSector = [...data.sectors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "Cross-sector";
        const sharePct = Math.round((data.total / totalAll) * 100);
        return {
          code,
          name: countryName(code),
          total: data.total,
          confirmed: data.confirmed,
          claimed: data.claimed,
          sharePct,
          topSector,
        };
      });
  }, [incidents]);

  const sortedCountries = useMemo(() => {
    const factor = sortDir === "ascending" ? 1 : -1;
    return [...countryLeaderboardBase].sort((a, b) => {
      if (sortKey === "name") return factor * TEXT_COLLATOR.compare(a.name, b.name);
      return factor * (a[sortKey] - b[sortKey]);
    });
  }, [countryLeaderboardBase, sortKey, sortDir]);

  const handleSortCountries = (nextKey: CountrySortKey, label: string) => {
    soundEngine.playClick();
    const nextDir: SortDirection =
      sortKey === nextKey ? (sortDir === "ascending" ? "descending" : "ascending") : nextKey === "name" ? "ascending" : "descending";
    setSortKey(nextKey);
    setSortDir(nextDir);
    setSortAnnouncement(`Sorted by ${label}, ${nextDir}, ${countryLeaderboardBase.length} rows`);
  };

  // Compute live Targeted Sector distribution from snapshot incidents
  const sectorDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inc of incidents) {
      const raw = inc.sector?.trim();
      const label = raw ? raw.replace(/\b\w/g, (c) => c.toUpperCase()) : "General / Unspecified";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const max = Math.max(1, ...counts.values());
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([sector, count]) => ({ sector, count, pct: Math.round((count / max) * 100) }));
  }, [incidents]);

  // Compute real Adversary Origin Nexus counts from live snapshot incidents
  const adversaryOrigins = useMemo(() => {
    return NEXUS_DEFINITIONS.map((def) => {
      const matchedIncidents = incidents.filter((inc) => {
        const haystack = `${inc.actor ?? ""} ${inc.title}`.toLowerCase();
        return def.matchers.some((m) => haystack.includes(m));
      }).length;
      const matchedC2 = botnetC2s.filter((n) => n.country === def.code).length;
      const threatLevel =
        matchedIncidents >= 15 ? "CRITICAL" : matchedIncidents >= 5 ? "SEVERE" : matchedIncidents >= 1 ? "ACTIVE" : "MONITORED";
      return {
        ...def,
        matchedIncidents,
        matchedC2,
        threatLevel,
      };
    });
  }, [incidents, botnetC2s]);

  // Filter and fly to country
  const handleFilterCountry = (code: string) => {
    soundEngine.playClick();
    setCountry(code);
    onClose();
    toast.success(`Map filtered to ${countryName(code)}`);
  };

  // Fly to C2 Node (Globe's selectedC2Id effect smoothly locks camera once without racing)
  const handleFlyToC2 = (node: BotnetC2Node) => {
    soundEngine.playClick();
    selectC2(node.id);
    onClose();
    toast.info(`Inspecting C2 Node ${node.ip} (${node.framework})`);
  };

  // Export spec-compliant STIX 2.1 bundle
  const handleExportMatrix = () => {
    soundEngine.playRadarPing();
    const payload = buildMatrixStix21Bundle(snapshot, snapshot.generatedAt);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `titan-threat-matrix-${snapshot.generatedAt.slice(0, 10)}.stix21.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("STIX 2.1 Threat Matrix bundle exported");
  };

  const copyText = async (text: string, message: string) => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(text);
      toast.success(message);
    } catch {
      toast.error("Clipboard access denied in this browser context");
    }
  };

  return (
    <TacticalDialog open={open} onClose={onClose} labelledBy="threat-matrix-title" className="max-w-5xl">
      <div className="flex h-[84vh] flex-col overflow-hidden text-ink">
        {/* Header Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-500/10 ring-1 ring-red-500/20", posture.tone)}>
              <Radioactive size={20} weight="duotone" className="motion-safe:animate-spin" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h2 id="threat-matrix-title" className="font-mono text-sm font-bold tracking-tight text-ink sm:text-base">
                  GLOBAL CYBER THREAT MATRIX
                </h2>
                <span className={cn("whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider ring-1", posture.badgeBg, posture.borderTone)}>
                  {posture.pillLabel}: {posture.tag}
                </span>
                {telemetry?.infocon && (
                  <span className="hidden whitespace-nowrap rounded bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3 ring-1 ring-white/10 sm:inline-block">
                    INFOCON: {telemetry.infocon}
                  </span>
                )}
              </div>
              <p className="hidden font-mono text-xs text-ink-3 sm:block">
                Live multi-source geopolitical threat velocity, C2 infrastructure, and active OSINT sensor feeds
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleExportMatrix}
              className="press flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-hairline bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] text-ink-2 hover:bg-surface-3 hover:text-ink sm:px-3 sm:text-xs"
            >
              <Export size={14} />
              <span>STIX 2.1</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="press rounded-lg p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink"
              aria-label="Close Global Cyber Threat Matrix"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Tactical Key Metrics Ribbon */}
        <div className="grid shrink-0 grid-cols-2 gap-px border-b border-hairline bg-hairline sm:grid-cols-4 font-mono">
          <div className="bg-surface p-3.5">
            <span className="text-[10px] uppercase tracking-wider text-ink-4">Incidents Tracked (24h)</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-red-400 tabular">{snapshot.stats.incidents24h}</span>
              <span className="text-[10.5px] text-ink-4 tabular">{hourlyVelocity}/hr cadence</span>
            </div>
          </div>
          <div className="bg-surface p-3.5">
            <span className="text-[10px] uppercase tracking-wider text-ink-4">Botnet C2 Beacons</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-fuchsia-400 tabular">{botnetC2s.length}</span>
              <span className="text-[10.5px] text-fuchsia-400/80">Cobalt Strike & Feodo</span>
            </div>
          </div>
          <div className="bg-surface p-3.5">
            <span className="text-[10px] uppercase tracking-wider text-ink-4">Live Phishing URLs</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-amber-400 tabular">{telemetry?.phishing.activeUrls ?? 0}</span>
              <span className="text-[10.5px] text-ink-4">
                {darkWebStats?.groupsOnline ? `${darkWebStats.groupsOnline} leak sites` : "OpenPhish feed"}
              </span>
            </div>
          </div>
          <div className="bg-surface p-3.5">
            <span className="text-[10px] uppercase tracking-wider text-ink-4">Weaponized KEV (30d)</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold text-cyan-400 tabular">{snapshot.stats.kevAdded30d}</span>
              <span className="text-[10.5px] text-cyan-400/80">CISA KEV active</span>
            </div>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 sm:px-6">
          <div className="min-w-0 flex-1">
            <Segmented<MatrixTab>
              kind="tab"
              scrollable
              label="Threat matrix views"
              value={tab}
              onChange={(next) => {
                soundEngine.playClick();
                setTab(next);
              }}
              options={[
                { value: "overview", label: "Overview" },
                { value: "countries", label: "Target Nations" },
                { value: "c2nodes", label: `C2 Nodes (${botnetC2s.length})` },
                { value: "telemetry", label: "Live IoCs & Sectors" },
                { value: "adversaries", label: "State Nexus" },
              ]}
            />
          </div>
          <span className="hidden shrink-0 font-mono text-[11px] text-ink-4 md:inline">
            SNAPSHOT: {updatedUtc}
          </span>
        </div>

        {/* Tab Body Contents */}
        <div role="tabpanel" aria-label={`Threat matrix ${tab} panel`} className="flex-1 overflow-y-auto overscroll-contain p-4 font-mono sm:p-6">
          {tab === "overview" && (
            <div className="space-y-6">
              {/* Deterministic Readiness Assessment Card */}
              <div className={cn("rounded-xl border bg-surface-2/80 p-5", posture.borderTone)}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <span className={cn("text-[11px] font-bold uppercase tracking-wider", posture.tone)}>
                      {posture.title} SITUATIONAL ASSESSMENT
                    </span>
                    <h3 className="mt-1 font-sans text-base font-semibold text-ink">
                      Deterministic Multi-Feed Global Cyber Readiness Summary
                    </h3>
                    <p className="mt-2 font-sans text-xs leading-relaxed text-ink-3">{posture.summary}</p>
                  </div>
                  <div className={cn("flex shrink-0 flex-col items-center justify-center rounded-lg border px-4 py-2 bg-space/70", posture.borderTone)}>
                    <span className="text-[10px] text-ink-4">ALERT TIER</span>
                    <span className={cn("text-2xl font-black", posture.tone)}>{posture.pillLabel}</span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-ink-3">
                  <div className="flex items-center gap-1.5">
                    <Pulse size={14} className={posture.tone} />
                    <span className="tabular">Observed Cadence: {hourlyVelocity} incidents/hr</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldWarning size={14} className="text-amber-400" />
                    <span className="tabular">Weaponized KEV Flaws: {snapshot.stats.kevAdded30d}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Broadcast size={14} className="text-fuchsia-400" />
                    <span className="tabular">Compromised Hosts (ET): {telemetry?.compromisedHostsCount ?? 0}</span>
                  </div>
                </div>
              </div>

              {/* Two Column Summary Grid */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {/* Top Targeted Nations Preview */}
                <div className="rounded-xl border border-hairline bg-surface-2/60 p-4">
                  <div className="flex items-center justify-between border-b border-hairline pb-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-ink">
                      <Globe size={14} className="text-cyan-400" />
                      TOP TARGETED NATIONS
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab("countries")}
                      className="text-[11px] text-cyan-400 hover:underline"
                    >
                      VIEW ALL {countryLeaderboardBase.length}
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-hairline">
                    {countryLeaderboardBase.slice(0, 5).map((c, i) => (
                      <div key={c.code} className="flex items-center justify-between py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-ink-4 tabular">0{i + 1}.</span>
                          <span className="font-bold text-ink">{c.name}</span>
                          <span className="rounded bg-surface px-1 py-0.5 text-[9px] text-ink-3">{c.code}</span>
                        </div>
                        <div className="flex items-center gap-3 tabular">
                          <span className="text-ink-3">{c.total} incidents</span>
                          <span className="rounded bg-red-950/60 px-1.5 py-0.5 text-[10px] font-bold text-red-400">
                            {c.sharePct}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Targeted Sector Distribution Preview */}
                <div className="rounded-xl border border-hairline bg-surface-2/60 p-4">
                  <div className="flex items-center justify-between border-b border-hairline pb-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-ink">
                      <ChartBar size={14} className="text-cyan-400" />
                      LIVE SECTOR EXPOSURE
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab("telemetry")}
                      className="text-[11px] text-cyan-400 hover:underline"
                    >
                      LIVE IOC SENSORS
                    </button>
                  </div>
                  <div className="mt-3 space-y-2.5 text-xs">
                    {sectorDistribution.slice(0, 6).map((item) => (
                      <div key={item.sector} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate text-ink-2">{item.sector}</span>
                          <span className="font-bold text-ink tabular">{item.count}</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full rounded-full bg-cyan-400" style={{ width: `${item.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "countries" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                <span>Top victim jurisdictions in the active 30-day rotation (click any column header to sort)</span>
                <span>Click Filter to isolate globe view</span>
              </div>

              <div role="status" className="sr-only">
                {sortAnnouncement}
              </div>

              <div
                role="region"
                tabIndex={0}
                aria-labelledby="matrix-country-caption"
                className="max-h-[420px] overflow-auto rounded-xl border border-hairline focus-visible:outline-2 focus-visible:outline-cyan-400"
              >
                <table className="w-full min-w-[620px] border-separate border-spacing-0 text-left text-xs">
                  <caption id="matrix-country-caption" className="sr-only">
                    Top targeted countries ranked by incident volume in the current threat snapshot
                  </caption>
                  <thead className="sticky top-0 z-10 bg-surface-2 text-[10.5px] uppercase tracking-wider text-ink-4">
                    <tr>
                      <th scope="col" className="border-b border-hairline px-4 py-2.5">
                        Rank
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortKey === "name" ? sortDir : undefined}
                        className="border-b border-hairline p-0"
                      >
                        <button
                          type="button"
                          onClick={() => handleSortCountries("name", "Country")}
                          className="flex min-h-9 w-full items-center gap-1 px-4 py-2.5 text-left uppercase tracking-wider text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400"
                        >
                          <span>Country</span>
                          {sortKey === "name" && (
                            <span aria-hidden="true" className="text-cyan-400">
                              {sortDir === "ascending" ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
                            </span>
                          )}
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortKey === "total" ? sortDir : undefined}
                        className="border-b border-hairline p-0"
                      >
                        <button
                          type="button"
                          onClick={() => handleSortCountries("total", "Total Incidents")}
                          className="flex min-h-9 w-full items-center gap-1 px-4 py-2.5 text-left uppercase tracking-wider text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400"
                        >
                          <span>Total Incidents</span>
                          {sortKey === "total" && (
                            <span aria-hidden="true" className="text-cyan-400">
                              {sortDir === "ascending" ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
                            </span>
                          )}
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortKey === "confirmed" ? sortDir : undefined}
                        className="border-b border-hairline p-0"
                      >
                        <button
                          type="button"
                          onClick={() => handleSortCountries("confirmed", "Confirmed")}
                          className="flex min-h-9 w-full items-center gap-1 px-4 py-2.5 text-left uppercase tracking-wider text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400"
                        >
                          <span>Confirmed</span>
                          {sortKey === "confirmed" && (
                            <span aria-hidden="true" className="text-cyan-400">
                              {sortDir === "ascending" ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
                            </span>
                          )}
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortKey === "sharePct" ? sortDir : undefined}
                        className="border-b border-hairline p-0"
                      >
                        <button
                          type="button"
                          onClick={() => handleSortCountries("sharePct", "Global Share")}
                          className="flex min-h-9 w-full items-center gap-1 px-4 py-2.5 text-left uppercase tracking-wider text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400"
                        >
                          <span>Share</span>
                          {sortKey === "sharePct" && (
                            <span aria-hidden="true" className="text-cyan-400">
                              {sortDir === "ascending" ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
                            </span>
                          )}
                        </button>
                      </th>
                      <th scope="col" className="border-b border-hairline px-4 py-2.5">
                        Primary Sector
                      </th>
                      <th scope="col" className="border-b border-hairline px-4 py-2.5 text-right">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline bg-surface">
                    {sortedCountries.map((c, i) => (
                      <tr key={c.code} className="transition-colors hover:bg-surface-2">
                        <td className="border-b border-hairline/60 px-4 py-3 font-bold text-ink-4 tabular">#{i + 1}</td>
                        <th scope="row" className="border-b border-hairline/60 px-4 py-3 font-normal">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink">{c.name}</span>
                            <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[10px] text-ink-3">{c.code}</span>
                          </div>
                        </th>
                        <td className="border-b border-hairline/60 px-4 py-3 font-bold text-ink tabular">{c.total}</td>
                        <td className="border-b border-hairline/60 px-4 py-3 text-confirmed tabular">{c.confirmed}</td>
                        <td className="border-b border-hairline/60 px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-3">
                              <div className="h-full bg-red-400" style={{ width: `${Math.min(100, c.sharePct * 2)}%` }} />
                            </div>
                            <span className="text-ink-3 tabular">{c.sharePct}%</span>
                          </div>
                        </td>
                        <td className="border-b border-hairline/60 px-4 py-3 text-ink-3">{c.topSector}</td>
                        <td className="border-b border-hairline/60 px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleFilterCountry(c.code)}
                            className="press rounded border border-hairline bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-cyan-400 hover:bg-cyan-500 hover:text-space"
                          >
                            FILTER MAP
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "c2nodes" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                <span>Active command and control infrastructure tracked via live Cobalt Strike and Feodo telemetry</span>
                <span className="font-bold text-fuchsia-400 tabular">{botnetC2s.length} NODES TRACKED</span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {botnetC2s.map((node) => (
                  <div
                    key={node.id}
                    className="flex flex-col justify-between rounded-xl border border-hairline bg-surface-2/60 p-3.5 transition-colors hover:border-fuchsia-500/40"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "size-2 rounded-full",
                              node.status === "active" ? "bg-fuchsia-400 motion-safe:animate-ping" : "bg-ink-4",
                            )}
                          />
                          <span className="font-bold text-ink tabular">{node.ip}</span>
                          <span className="rounded bg-fuchsia-950/60 px-1.5 py-0.5 text-[10px] text-fuchsia-300 tabular">
                            PORT {node.port}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[9px] font-bold",
                            node.status === "active"
                              ? "bg-emerald-950/50 text-emerald-400"
                              : "bg-white/[0.06] text-ink-3",
                          )}
                        >
                          {node.status.toUpperCase()}
                        </span>
                      </div>

                      <div className="mt-2 space-y-0.5 text-[11.5px] text-ink-3">
                        <p className="truncate text-ink">
                          <span className="text-ink-4">Framework:</span> {node.framework}
                        </p>
                        <p className="truncate">
                          <span className="text-ink-4">ASN:</span> {node.asn || "Unattributed Autonomous System"}
                        </p>
                        <p>
                          <span className="text-ink-4">Location:</span>{" "}
                          {node.country === "XX"
                            ? "Unattributed jurisdiction"
                            : node.city
                              ? `${node.city}, ${countryName(node.country)} (${node.country})`
                              : `${countryName(node.country)} (${node.country})`}
                        </p>
                        <p className="text-[10px] text-ink-4 tabular">
                          {node.sleepTime !== undefined ? `Sleep: ${node.sleepTime}ms | ` : ""}
                          {node.jitter !== undefined ? `Jitter: ${node.jitter}% | ` : ""}
                          Last Seen: {shortDate(node.lastSeen)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2 text-[11px]">
                      <a
                        href={`https://www.virustotal.com/gui/ip-address/${encodeURIComponent(node.ip)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10.5px] text-cyan-300 hover:underline"
                      >
                        <span>VT IP</span>
                        <ArrowUpRight size={10} />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleFlyToC2(node)}
                        className="press flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-0.5 text-fuchsia-300 hover:bg-fuchsia-500 hover:text-space"
                      >
                        <Crosshair size={12} />
                        <span>INSPECT & TRACK</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "telemetry" && (
            <div className="space-y-6">
              {/* SANS DShield Live Top Attacking IPs */}
              <div className="rounded-xl border border-hairline bg-surface-2/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                  <div className="flex items-center gap-2">
                    <Broadcast size={15} className="text-cyan-400" />
                    <span className="text-xs font-bold text-ink">SANS DSHIELD TOP ATTACKING SOURCES (LIVE)</span>
                  </div>
                  <span className="text-[10.5px] text-ink-4">
                    InfoCon: <strong className="uppercase text-ink-2">{telemetry?.infocon ?? "green"}</strong>
                  </span>
                </div>

                {telemetry && telemetry.dshieldTopIps.length > 0 ? (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {telemetry.dshieldTopIps.slice(0, 12).map((src) => (
                      <div
                        key={src.ip}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-surface px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-ink-4 tabular">#{src.rank}</span>
                            <span className="truncate font-bold text-ink tabular">{src.ip}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-ink-4 tabular">
                            {src.reports.toLocaleString()} reports · {src.targets.toLocaleString()} targets
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void copyText(src.ip, `Copied ${src.ip}`)}
                            className="press rounded p-1 text-ink-4 hover:bg-white/10 hover:text-ink"
                            aria-label={`Copy IP ${src.ip}`}
                          >
                            <Copy size={12} />
                          </button>
                          <a
                            href={`https://www.virustotal.com/gui/ip-address/${encodeURIComponent(src.ip)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="press rounded p-1 text-cyan-400 hover:bg-cyan-500/15"
                            title={`Inspect ${src.ip} on VirusTotal`}
                            aria-label={`Inspect ${src.ip} on VirusTotal`}
                          >
                            <ArrowUpRight size={12} />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 font-sans text-xs text-ink-4">
                    SANS DShield live sensor feed did not return entries on this snapshot refresh.
                  </p>
                )}
              </div>

              {/* OpenPhish Live Phishing Campaigns */}
              <div className="rounded-xl border border-hairline bg-surface-2/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                  <div className="flex items-center gap-2">
                    <Fish size={15} className="text-amber-400" />
                    <span className="text-xs font-bold text-ink">OPENPHISH LIVE PHISHING INFRASTRUCTURE</span>
                  </div>
                  <span className="text-[10.5px] text-amber-300 tabular">
                    {telemetry?.phishing.activeUrls ?? 0} active URLs · {telemetry?.phishing.uniqueDomains ?? 0} unique domains
                  </span>
                </div>

                {telemetry && telemetry.phishing.topBrands.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {telemetry.phishing.topBrands.map((b) => (
                      <span
                        key={b.brand}
                        className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10.5px] text-amber-200 tabular"
                      >
                        {b.brand}: {b.count}
                      </span>
                    ))}
                  </div>
                )}

                {telemetry && telemetry.phishing.samples.length > 0 ? (
                  <div className="mt-3 space-y-1.5">
                    {telemetry.phishing.samples.slice(0, 8).map((sample, idx) => (
                      <div
                        key={`${sample.domain}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-surface px-3 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-ink-2" title={sample.defangedUrl}>
                            {sample.defangedUrl}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {sample.brand && (
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] text-ink-3">
                              {sample.brand}
                            </span>
                          )}
                          <a
                            href={`https://www.virustotal.com/gui/domain/${encodeURIComponent(sample.domain)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[10px] text-cyan-300 hover:underline"
                          >
                            <span>VT</span>
                            <ArrowUpRight size={10} />
                          </a>
                        </div>
                      </div>
                    ))}
                    <p className="pt-1 font-sans text-[11px] text-ink-4">
                      All phishing URLs are intentionally defanged (hxxp / [.]) to prevent accidental navigation.
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 font-sans text-xs text-ink-4">
                    OpenPhish feed did not return active entries on this snapshot refresh.
                  </p>
                )}
              </div>

              {/* Emerging Threats Compromised Hosts Blocklist */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-2/60 p-4">
                <div>
                  <span className="text-xs font-bold text-ink">PROOFPOINT EMERGING THREATS COMPROMISED HOSTS</span>
                  <p className="mt-0.5 font-sans text-xs text-ink-3">
                    {telemetry?.compromisedHostsCount
                      ? `${telemetry.compromisedHostsCount.toLocaleString()} active compromised host IPs indexed and cross-referenced in Target Recon.`
                      : "Compromised hosts feed awaiting next snapshot refresh."}
                  </p>
                </div>
                {telemetry && telemetry.compromisedSample.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        telemetry.compromisedSample.slice(0, 50).join("\n"),
                        "Copied top 50 Emerging Threats compromised IPs",
                      )
                    }
                    className="press flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/12 px-3 py-1.5 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20"
                  >
                    <Copy size={12} />
                    <span>COPY TOP 50 BLOCKLIST</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === "adversaries" && (
            <div className="space-y-4">
              <div className="text-xs text-ink-3">
                Geopolitical threat actor clusters correlated against live incidents and C2 infrastructure in the active snapshot
              </div>

              <div className="space-y-4">
                {adversaryOrigins.map((a) => (
                  <div key={a.nexus} className={`rounded-xl border p-5 ${a.accent}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                            <Skull size={15} />
                            <span>{a.nexus}</span>
                          </h4>
                          <span className="rounded bg-surface px-2 py-0.5 text-[10px] font-bold text-ink-3">
                            ORIGIN: {a.code}
                          </span>
                        </div>
                        <p className="mt-1 font-sans text-xs text-ink-2">{a.motives}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="rounded bg-surface px-2.5 py-1 text-xs font-bold text-ink tabular">
                          {a.matchedIncidents} SNAPSHOT INCIDENTS
                        </span>
                        <span className="text-[10px] text-ink-3 tabular">
                          {a.matchedC2} C2 nodes in {a.code} · {a.threatLevel}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 border-t border-white/10 pt-3">
                      <span className="text-[10px] uppercase tracking-wider text-ink-4">
                        Tracked APT Units & Cartels:
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {a.threatActors.map((actor) => (
                          <button
                            key={actor}
                            type="button"
                            onClick={() => {
                              soundEngine.playClick();
                              selectActor(actor.split(" ")[0]);
                              onClose();
                            }}
                            className="press flex items-center gap-1 rounded-md border border-white/10 bg-black/40 px-2.5 py-1 text-xs text-ink hover:border-cyan-400 hover:text-cyan-300"
                          >
                            <span>{actor}</span>
                            <ArrowSquareOut size={12} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </TacticalDialog>
  );
}
