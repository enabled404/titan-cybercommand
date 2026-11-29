"use client";

import { Radioactive, Siren } from "@phosphor-icons/react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { soundEngine } from "@/lib/audio/sound-engine";
import { type PostureStats, computeCyberPosture } from "@/lib/readiness";
import { cn } from "@/lib/utils";

export type { PostureStats };

const INFOCON_TONE: Record<string, string> = {
  green: "text-emerald-400",
  yellow: "text-amber-400",
  orange: "text-orange-400",
  red: "text-confirmed",
};

export function DefconBadge({ stats, onOpenThreatMatrix }: { stats?: PostureStats; onOpenThreatMatrix?: () => void }) {
  const posture = computeCyberPosture(stats);

  return (
    <Popover>
      <PopoverTrigger
        onClick={() => soundEngine.playClick()}
        className={cn(
          "press glass-pill hidden h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[10.5px] font-mono tracking-wider transition-colors sm:flex",
          posture.hoverClass,
        )}
        title="Global Cyber Readiness Posture"
      >
        <span className="relative flex size-2 shrink-0">
          <span className={cn("absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping", posture.dotBg)} />
          <span className={cn("relative inline-flex size-2 rounded-full", posture.dotBg)} />
        </span>
        <span className={cn("whitespace-nowrap font-bold", posture.tone)}>{posture.pillLabel}</span>
        <span className="hidden min-[1680px]:inline whitespace-nowrap text-ink-4">| {posture.tag}</span>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="w-80 max-w-[calc(100vw-2rem)] rounded-[16px] border-0 bg-surface p-3.5 ring-1 ring-hairline-2 shadow-2xl font-mono text-[12px] text-ink"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <div className="flex items-center gap-2">
            <Siren size={16} className={cn(posture.tone, "motion-safe:animate-pulse")} />
            <span className="font-bold text-ink">{posture.title}</span>
          </div>
          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold", posture.badgeBg)}>{posture.statusBadge}</span>
        </div>

        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-3 font-sans">{posture.summary}</p>

        {stats ? (
          <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5 text-[11px]">
            {posture.infocon && (
              <div className="flex items-center justify-between text-ink-3">
                <span>SANS ISC InfoCon:</span>
                <span className={cn("font-bold uppercase", INFOCON_TONE[posture.infocon] ?? "text-cyan-400")}>
                  {posture.infocon}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-ink-3">
              <span>Incidents (24h window):</span>
              <span className="font-bold text-ink tabular">{stats.incidents24h}</span>
            </div>
            <div className="flex items-center justify-between text-ink-3">
              <span>CISA KEV Added (30d):</span>
              <span className="font-bold text-confirmed tabular">{stats.kevAdded30d}</span>
            </div>
            <div className="flex items-center justify-between text-ink-3">
              <span>Critical CVEs (72h):</span>
              <span className="font-bold text-cyan-400 tabular">{stats.criticalCves72h}</span>
            </div>
            <div className="flex items-center justify-between text-ink-3">
              <span>Active Outages Tracked:</span>
              <span className="font-bold text-ink tabular">{stats.outagesActive}</span>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5 text-[11px]">
            <div className="flex items-center justify-between text-ink-3">
              <span>Threat Feeds:</span>
              <span className="font-bold text-cyan-400">ONLINE</span>
            </div>
            <div className="flex items-center justify-between text-ink-3">
              <span>CVE / KEV Index:</span>
              <span className="font-bold text-ink">CACHED SNAPSHOT</span>
            </div>
          </div>
        )}

        {onOpenThreatMatrix && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onOpenThreatMatrix();
            }}
            className="press mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-950/30 py-1.5 font-mono text-[11px] font-bold text-red-300 hover:bg-red-950/60 transition-colors"
          >
            <Radioactive size={13} weight="bold" />
            <span>OPEN THREAT MATRIX (X)</span>
          </button>
        )}

        <div className="mt-2.5 rounded-lg bg-surface-2 p-2 text-[10.5px] text-ink-4 leading-normal font-sans">
          *Readiness tier is computed deterministically from current snapshot 24h incidents, 30d CISA KEV additions, 72h critical CVEs, SANS ISC InfoCon, and active outage feeds.
        </div>
      </PopoverContent>
    </Popover>
  );
}
