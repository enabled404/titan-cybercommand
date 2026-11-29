"use client";

import { ArrowUpRight, Check, Copy, Crosshair, FileCode, Radio, ShieldWarning, Terminal, X } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";

import { useMapInstance } from "@/components/map/map-instance";
import { soundEngine } from "@/lib/audio/sound-engine";
import { countryName } from "@/lib/countries";
import { shortDate } from "@/lib/format";
import { buildC2Stix21Bundle } from "@/lib/stix";
import type { BotnetC2Node } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSituation } from "@/stores/situation";

function clampPort(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 443;
}

function buildSuricataRule(node: BotnetC2Node): string {
  const framework = node.framework.replace(/["\\;\r\n]/g, "").slice(0, 48);
  const ip = node.ip.replace(/[^0-9a-fA-F:.]/g, "");
  const port = clampPort(node.port);
  const sid = 9000000 + (Math.abs(node.id.split("").reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)) % 999999);
  return `alert tcp $HOME_NET any -> ${ip} ${port} (msg:"TITAN C2 ${framework} Beacon Outbound"; flow:to_server,established; classtype:trojan-activity; sid:${sid}; rev:1;)`;
}

function buildFirewallRule(node: BotnetC2Node): string {
  const safeIp = node.ip.replace(/[^0-9a-fA-F:.]/g, "");
  const cidr = safeIp.includes(":") ? "/128" : "/32";
  const framework = node.framework.replace(/[\r\n#;]/g, "").slice(0, 48);
  const country = node.country === "XX" ? "Unattributed" : node.country.replace(/[^A-Z]/gi, "").slice(0, 4);
  const port = clampPort(node.port);
  return `${safeIp}${cidr}  # ${framework} (${country}) port ${port}`;
}

export function C2InspectorPanel({ node, peers }: { node: BotnetC2Node; peers: BotnetC2Node[] }) {
  const map = useMapInstance((s) => s.map);
  const selectC2 = useSituation((s) => s.selectC2);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const suricataRule = buildSuricataRule(node);
  const firewallRule = buildFirewallRule(node);
  const hasGeo = node.country !== "XX" && (node.lat !== 0 || node.lon !== 0);
  const jurisdictionLabel = node.country === "XX" ? "Unattributed" : `${countryName(node.country)} (${node.country})`;

  const copyText = async (key: string, text: string, label: string) => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(label);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      toast.error("Clipboard access denied in this browser context");
    }
  };

  const handleLocate = () => {
    if (!hasGeo) return;
    soundEngine.playSonarPing();
    if (map) {
      map.flyTo({
        center: [node.lon, node.lat],
        zoom: 5.4,
        pitch: 42,
        duration: 1600,
        essential: true,
      });
    }
  };

  const handleExportStix = () => {
    soundEngine.playRadarPing();
    const bundle = buildC2Stix21Bundle(node);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `titan-c2-${node.ip.replace(/[^0-9a-fA-F]+/g, "-")}.stix21.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`STIX 2.1 bundle exported for ${node.ip}`);
  };

  const hasTiming = node.sleepTime !== undefined || node.jitter !== undefined;
  const jitterPct = node.jitter !== undefined ? Math.max(0, Math.min(100, node.jitter)) : null;
  const sleepSec = node.sleepTime !== undefined ? (node.sleepTime / 1000).toFixed(1) : null;

  return (
    <aside
      aria-label={`C2 beacon ${node.ip}`}
      className="drawer-surface pointer-events-auto absolute inset-x-0 bottom-0 top-[max(22dvh,var(--map-top))] z-30 flex flex-col overflow-hidden rounded-t-[24px] pb-[env(safe-area-inset-bottom)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-6 motion-safe:duration-300 md:inset-x-auto md:bottom-4 md:right-4 md:top-[var(--map-top)] md:w-[440px] md:rounded-[22px] md:pb-0 md:motion-safe:slide-in-from-bottom-0 md:motion-safe:slide-in-from-right-6"
    >
      <button
        type="button"
        onClick={() => {
          soundEngine.playClick();
          selectC2(null);
        }}
        className="absolute right-3.5 top-3.5 z-10 flex size-8 items-center justify-center rounded-full bg-white/[0.06] text-ink-2 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.12] hover:text-ink"
        aria-label="Close C2 inspector"
      >
        <X className="size-4" />
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin">
        {/* Header */}
        <div className="px-6 pb-5 pt-6">
          <div className="flex items-center gap-3 pr-10">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-[12px] border border-fuchsia-500/35 bg-fuchsia-500/15 text-fuchsia-300">
              <Radio size={22} weight="duotone" className="motion-safe:animate-pulse" />
            </div>
            <div className="min-w-0">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-fuchsia-300">
                COMMAND & CONTROL BEACON
              </span>
              <h2 className="truncate font-mono text-[18px] font-bold leading-tight text-ink tabular sm:text-[21px]">
                {node.ip}:{node.port}
              </h2>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold uppercase",
                node.status === "active"
                  ? "bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-500/35"
                  : "bg-white/[0.06] text-ink-3 ring-1 ring-white/10",
              )}
            >
              <span className={cn("size-1.5 rounded-full", node.status === "active" ? "bg-fuchsia-400 motion-safe:animate-ping" : "bg-ink-4")} />
              {node.status === "active" ? "Active Beacon" : "Dormant Relay"}
            </span>

            <div className="flex items-center gap-1.5">
              {hasGeo && (
                <button
                  type="button"
                  onClick={handleLocate}
                  className="press flex h-7 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 font-mono text-[11px] font-bold text-ink-2 transition-colors hover:bg-white/10 hover:text-ink"
                >
                  <Crosshair className="size-3.5 text-fuchsia-400" />
                  <span>LOCATE</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportStix}
                className="press flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 font-mono text-[11px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20"
              >
                <FileCode className="size-3.5" />
                <span>STIX 2.1</span>
              </button>
            </div>
          </div>

          <p className="mt-3 text-[13px] leading-relaxed text-ink-3">
            Publicly observed C2 indicator from live tracker telemetry. Verify against local egress logs before automated blocking.
          </p>
        </div>

        {/* Telemetry Grid */}
        <section className="border-t border-white/[0.06] px-6 py-5">
          <h3 className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-4">
            Infrastructure Telemetry
          </h3>
          <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
            <div className="rounded-[14px] bg-white/[0.028] p-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
              <span className="text-[10px] uppercase text-ink-4">Framework</span>
              <div className="mt-1 font-bold text-fuchsia-300">{node.framework}</div>
            </div>
            <div className="rounded-[14px] bg-white/[0.028] p-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
              <span className="text-[10px] uppercase text-ink-4">Jurisdiction</span>
              <div className="mt-1 font-bold text-ink">{jurisdictionLabel}</div>
            </div>
            <div className="rounded-[14px] bg-white/[0.028] p-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
              <span className="text-[10px] uppercase text-ink-4">Beacon Protocol</span>
              <div className="mt-1 font-bold text-ink">{node.beaconType || "HTTPS"}</div>
            </div>
            <div className="rounded-[14px] bg-white/[0.028] p-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
              <span className="text-[10px] uppercase text-ink-4">Last Observed</span>
              <div className="mt-1 font-bold text-ink">{shortDate(node.lastSeen)}</div>
            </div>
          </div>

          <div className="mt-2.5 space-y-2 rounded-[14px] bg-white/[0.028] p-3.5 font-mono text-xs shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase text-ink-4">Autonomous System</span>
              <span className="truncate text-right text-[11.5px] text-ink-2">{node.asn || "Unattributed ASN"}</span>
            </div>
            {node.uriPath && (
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-[10px] uppercase text-ink-4">Malleable URI Path</span>
                <span className="truncate text-right text-[11.5px] text-cyan-300">{node.uriPath}</span>
              </div>
            )}
            {hasTiming && (
              <div className="border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[10px] uppercase text-ink-4">
                  <span>Sleep / Jitter Profile</span>
                  <span className="text-ink-2 tabular">
                    {[sleepSec ? `${sleepSec}s sleep` : null, jitterPct !== null ? `${jitterPct}% jitter` : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {jitterPct !== null && (
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div className="h-full rounded-full bg-fuchsia-400" style={{ width: `${Math.max(4, jitterPct)}%` }} />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* External OSINT & VirusTotal Verification */}
        <section className="border-t border-white/[0.06] px-6 py-5">
          <h3 className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-4">
            External Threat Intelligence
          </h3>
          <div className="flex flex-wrap gap-2">
            <a
              href={`https://www.virustotal.com/gui/ip-address/${encodeURIComponent(node.ip)}`}
              target="_blank"
              rel="noreferrer"
              className="press inline-flex h-8 items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/12 px-3 font-mono text-[11px] font-bold text-cyan-300 transition-colors hover:bg-cyan-500/20"
            >
              <span>VIRUSTOTAL IP INTEL</span>
              <ArrowUpRight className="size-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void copyText("ip", `${node.ip}:${node.port}`, "Copied C2 IP:Port indicator")}
              className="press inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.04] px-3 font-mono text-[11px] text-ink-2 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)] hover:bg-white/[0.08] hover:text-ink"
            >
              {copiedKey === "ip" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              <span>COPY IP:PORT</span>
            </button>
          </div>
        </section>

        {/* Defensive SIEM / IDS Detection Rules */}
        <section className="border-t border-white/[0.06] px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-4">
              <Terminal className="size-3.5 text-cyan-400" />
              Defensive Detection Rules
            </h3>
          </div>

          <div className="space-y-3">
            <div className="rounded-[14px] bg-space p-3 ring-1 ring-white/[0.07]">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase text-ink-4">
                <span>Suricata IDS Signature</span>
                <button
                  type="button"
                  onClick={() => void copyText("suricata", suricataRule, "Suricata IDS rule copied")}
                  className="press inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                >
                  {copiedKey === "suricata" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  <span>{copiedKey === "suricata" ? "COPIED" : "COPY"}</span>
                </button>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-ink-2">
                {suricataRule}
              </pre>
            </div>

            <div className="rounded-[14px] bg-space p-3 ring-1 ring-white/[0.07]">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase text-ink-4">
                <span>Firewall Egress Block Entry</span>
                <button
                  type="button"
                  onClick={() => void copyText("fw", firewallRule, "Firewall block entry copied")}
                  className="press inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                >
                  {copiedKey === "fw" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  <span>{copiedKey === "fw" ? "COPIED" : "COPY"}</span>
                </button>
              </div>
              <code className="block break-all font-mono text-[11px] text-ink-2">{firewallRule}</code>
            </div>
          </div>
        </section>

        {/* Related Infrastructure Pivot */}
        {peers.length > 0 && (
          <section className="border-t border-white/[0.06] px-6 py-5">
            <h3 className="mb-3 flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-4">
              <ShieldWarning className="size-3.5 text-fuchsia-400" />
              Related C2 Nodes ({peers.length})
            </h3>
            <ul className="-mx-2 space-y-1">
              {peers.slice(0, 6).map((peer) => (
                <li key={peer.id}>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      selectC2(peer.id);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left font-mono text-xs transition-colors hover:bg-white/[0.05]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-ink">
                        {peer.ip}:{peer.port}
                      </div>
                      <div className="truncate text-[10.5px] text-ink-4">{peer.framework}</div>
                    </div>
                    <span className="shrink-0 rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-ink-3">
                      {peer.country === "XX" ? "N/A" : peer.country}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
