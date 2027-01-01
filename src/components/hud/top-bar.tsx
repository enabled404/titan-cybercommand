"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { Broadcast, ClockCounterClockwise, Compass, Crosshair, FilmSlate, Heart, Lightning, MagnifyingGlass, Radioactive, ShieldCheck } from "@phosphor-icons/react";

import { AuthButton } from "@/components/auth/auth-button";
import { AudioButton } from "@/components/hud/audio-button";
import { DefconBadge, type PostureStats } from "@/components/hud/defcon-badge";
import { RecordDemoButton } from "@/components/hud/record-demo";
import { BrandMark, GithubIcon } from "@/components/icons/agents";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ACCOUNTS } from "@/lib/mode";
import { REPO_URL, TIP_JAR_URL } from "@/lib/site";
import { soundEngine } from "@/lib/audio/sound-engine";
import { cn } from "@/lib/utils";

/** `show` is the smallest screen an item appears on; "Am I affected?" is always there. */
const NAV = [
  { href: "/", label: "Map", show: "hidden md:flex" },
  { href: "/check", label: "Check", show: "flex" },
  { href: "/brief", label: "Brief", show: "hidden lg:flex" },
  { href: "/agents", label: "Agents", show: "hidden xl:flex" },
  ...(ACCOUNTS ? [{ href: "/pricing", label: "Pricing", show: "hidden xl:flex" }] : []),
];

function NavLinks({ pathname }: { pathname: string | null }) {
  return NAV.map((item) => {
    const active = pathname !== null && (item.href === "/" ? pathname === "/" : pathname.startsWith(item.href));
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={false}
        aria-label={item.href === "/check" ? item.label : undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => soundEngine.playClick()}
        className={cn(
          "press h-7 items-center whitespace-nowrap rounded-full px-2 text-[12px] transition-colors md:px-2.5",
          item.show,
          active ? "bg-white/[0.09] text-ink" : "text-ink-2 hover:text-ink",
        )}
      >
        {item.label}
      </Link>
    );
  });
}

function ActiveNavLinks() {
  return <NavLinks pathname={usePathname()} />;
}

export function TopBar({
  ticker,
  stats,
  onOpenAmIAffected,
  isAmIAffectedActive,
  onOpenThreatRadar,
  isThreatRadarActive,
  onOpenThreatMatrix,
  isThreatMatrixActive,
  onOpenWargames,
  onOpenRecon,
  onOpenShortcuts,
  onOpenDemo,
  onTogglePatrol,
  isPatrolActive,
  onToggleReplay,
  isReplayActive,
}: {
  ticker?: React.ReactNode;
  stats?: PostureStats;
  onOpenAmIAffected?: () => void;
  isAmIAffectedActive?: boolean;
  onOpenThreatRadar?: () => void;
  isThreatRadarActive?: boolean;
  onOpenThreatMatrix?: () => void;
  isThreatMatrixActive?: boolean;
  onOpenWargames?: () => void;
  onOpenRecon?: () => void;
  onOpenShortcuts?: () => void;
  onOpenDemo?: () => void;
  onTogglePatrol?: () => void;
  isPatrolActive?: boolean;
  onToggleReplay?: () => void;
  isReplayActive?: boolean;
}) {
  const [opsOpen, setOpsOpen] = useState(false);
  const hasTacticalOps = Boolean(
    onOpenAmIAffected || onOpenThreatRadar || onOpenThreatMatrix || onOpenRecon || onOpenWargames || onTogglePatrol || onOpenDemo || onToggleReplay,
  );

  return (
    <header className="pointer-events-auto flex h-14 items-center justify-between gap-1.5 bg-space/90 px-2.5 backdrop-blur-md border-b border-white/[0.06] min-[360px]:gap-2 min-[360px]:px-3 sm:gap-3 sm:px-4">
      {/* Brand & Readiness Posture */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        <Link
          href="/"
          onClick={() => soundEngine.playClick()}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full py-1 pl-0.5 pr-1 transition-opacity hover:opacity-90 min-[360px]:gap-2"
          aria-label="Titan Cyber Command home"
        >
          <BrandMark className="size-[18px] shrink-0 text-cyan-400 min-[360px]:size-[20px]" />
          <span className="font-semicondensed text-[13px] font-bold tracking-tight text-ink min-[360px]:text-[14px] sm:text-[16px] xl:text-[17px]">
            Titan <span className="text-cyan-400">Cyber Command</span>
          </span>
        </Link>
        <div className="hidden shrink-0 sm:block">
          <DefconBadge stats={stats} onOpenThreatMatrix={onOpenThreatMatrix} />
        </div>
      </div>

      {/* Center: Live CVE Ticker (Only at wide desktop viewports where it has real breathing room) */}
      {ticker ? (
        <div className="hidden min-w-0 max-w-[260px] flex-1 min-[1760px]:block">
          {ticker}
        </div>
      ) : null}

      {/* Right: Tactical Command Operations & Navigation */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Tactical Operations Segmented Dock (only on interactive Situation Room at >= 1440px) */}
        {hasTacticalOps && (
          <div className="glass-pill hidden items-center gap-0.5 rounded-full p-0.5 min-[1440px]:flex">
            {onOpenAmIAffected && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenAmIAffected();
                }}
                className={cn(
                  "press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] font-bold transition-colors",
                  isAmIAffectedActive
                    ? "bg-cyan-500/25 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                    : "text-cyan-300 hover:bg-cyan-500/15 hover:text-cyan-200",
                )}
                title="Launch 'Am I Affected?' domain posture and CVE exposure scanner (A)"
                aria-label="Am I Affected? Domain Exposure Scanner"
              >
                <ShieldCheck size={12} weight="bold" />
                <span className="hidden min-[1680px]:inline">AM I AFFECTED?</span>
                <span className="min-[1680px]:hidden">EXPOSURE</span>
              </button>
            )}
            {onOpenThreatRadar && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenThreatRadar();
                }}
                className={cn(
                  "press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] font-bold transition-colors",
                  isThreatRadarActive
                    ? "bg-cyan-500/25 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                    : "text-cyan-300 hover:bg-cyan-500/15 hover:text-cyan-200",
                )}
                title="Launch Live Threat Radar: Cartel Leaks & Breaking Wires (B)"
                aria-label="Live Threat Radar"
              >
                <span className="relative flex size-1.5 items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-cyan-400/60 motion-safe:animate-ping" />
                  <span className="size-1.5 rounded-full bg-cyan-400" />
                </span>
                <Broadcast size={12} weight="bold" />
                <span>RADAR</span>
              </button>
            )}
            {onOpenThreatMatrix && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenThreatMatrix();
                }}
                className={cn(
                  "press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] font-bold transition-colors",
                  isThreatMatrixActive
                    ? "bg-red-500/25 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.4)]"
                    : "text-red-400 hover:bg-red-500/15 hover:text-red-300",
                )}
                title="Launch Global Cyber Threat Matrix & Country Leaderboard (X)"
                aria-label="Global Cyber Threat Matrix"
              >
                <Radioactive size={12} weight="bold" />
                <span>MATRIX</span>
              </button>
            )}
            {onOpenRecon && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenRecon();
                }}
                className="press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] text-cyan-300 transition-colors hover:bg-cyan-500/15 hover:text-cyan-200"
                title="Launch Target Recon OSINT Scanner (R)"
                aria-label="Launch Target Recon OSINT Scanner"
              >
                <MagnifyingGlass size={12} weight="bold" />
                <span>RECON</span>
              </button>
            )}

            {onOpenWargames && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenWargames();
                }}
                className="press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] text-confirmed transition-colors hover:bg-confirmed/15 hover:text-red-300"
                title="Launch WarGames Simulation (W)"
                aria-label="Launch WarGames Simulation"
              >
                <Crosshair size={12} weight="bold" />
                <span>WARGAMES</span>
              </button>
            )}

            {onToggleReplay && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onToggleReplay();
                }}
                className={cn(
                  "press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] transition-colors",
                  isReplayActive
                    ? "bg-cyan-500/25 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                    : "text-ink-3 hover:bg-white/10 hover:text-ink",
                )}
                title="Replay last 24h of attacks in 30 seconds (Y)"
                aria-label={isReplayActive ? "Stop 24h Replay" : "Start 24h Attack Replay"}
              >
                <ClockCounterClockwise size={12} weight="bold" />
                <span>{isReplayActive ? "REPLAYING" : "REPLAY"}</span>
              </button>
            )}

            {onTogglePatrol && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onTogglePatrol();
                }}
                className={cn(
                  "press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] transition-colors",
                  isPatrolActive
                    ? "bg-cyan-500/25 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                    : "text-ink-3 hover:bg-white/10 hover:text-ink",
                )}
                title="Toggle Cinematic Auto-Patrol (P)"
                aria-label={isPatrolActive ? "Pause Cinematic Auto-Patrol" : "Start Cinematic Auto-Patrol"}
              >
                <Compass size={12} weight="bold" className={cn(isPatrolActive && "motion-safe:animate-spin [animation-duration:12s]")} />
                <span>{isPatrolActive ? "STOP PATROL" : "PATROL"}</span>
              </button>
            )}

            {onOpenDemo && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenDemo();
                }}
                className="press flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[10.5px] text-ink-2 transition-colors hover:bg-white/10 hover:text-ink"
                title="Watch Master 1080p Demo Video (V)"
                aria-label="Watch Master Demo Video"
              >
                <FilmSlate size={12} weight="bold" />
                <span>DEMO</span>
              </button>
            )}
          </div>
        )}

        {/* Compact Quick Operations Dropdown (below 1440px so brand & nav never overflow) */}
        {hasTacticalOps && (
          <div className="flex items-center min-[1440px]:hidden">
            <Popover open={opsOpen} onOpenChange={setOpsOpen}>
              <PopoverTrigger
                onClick={() => soundEngine.playClick()}
                className="press glass-pill flex h-7 items-center gap-1 rounded-full px-2 font-mono text-[11px] text-cyan-300"
                aria-label="Tactical Operations Menu"
              >
                <Lightning size={13} weight="bold" />
                <span className="hidden min-[360px]:inline">OPS</span>
              </PopoverTrigger>
              <PopoverContent
                side="bottom"
                align="end"
                className="w-48 rounded-xl border border-white/10 bg-surface/95 p-1.5 shadow-2xl backdrop-blur-md font-mono text-xs"
              >
                <div className="space-y-1">
                  {onOpenAmIAffected && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenAmIAffected();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-bold text-cyan-300 transition-colors hover:bg-cyan-500/15"
                    >
                      <ShieldCheck size={14} weight="bold" />
                      <span>Am I Affected? (A)</span>
                    </button>
                  )}
                  {onOpenThreatRadar && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenThreatRadar();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-bold text-cyan-300 transition-colors hover:bg-cyan-500/15"
                    >
                      <Broadcast size={14} weight="bold" />
                      <span>Threat Radar (B)</span>
                    </button>
                  )}
                  {onOpenThreatMatrix && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenThreatMatrix();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 font-bold text-red-400 transition-colors hover:bg-red-500/15"
                    >
                      <Radioactive size={14} weight="bold" />
                      <span>Threat Matrix (X)</span>
                    </button>
                  )}
                  {onOpenRecon && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenRecon();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-cyan-300 transition-colors hover:bg-cyan-500/15"
                    >
                      <MagnifyingGlass size={14} weight="bold" />
                      <span>Target Recon (R)</span>
                    </button>
                  )}
                  {onOpenWargames && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenWargames();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-confirmed transition-colors hover:bg-confirmed/15"
                    >
                      <Crosshair size={14} weight="bold" />
                      <span>WarGames Sim (W)</span>
                    </button>
                  )}
                  {onToggleReplay && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onToggleReplay();
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors",
                        isReplayActive ? "bg-cyan-500/20 font-bold text-cyan-200" : "text-ink-2 hover:bg-white/10",
                      )}
                      aria-label={isReplayActive ? "Stop 24h Replay" : "Start 24h Attack Replay"}
                    >
                      <ClockCounterClockwise size={14} weight="bold" />
                      <span>{isReplayActive ? "Stop 24h Replay" : "24h Replay (Y)"}</span>
                    </button>
                  )}

            {onTogglePatrol && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onTogglePatrol();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-ink-2 transition-colors hover:bg-white/10"
                    >
                      <Compass size={14} weight="bold" />
                      <span>{isPatrolActive ? "Stop Patrol" : "Auto-Patrol (P)"}</span>
                    </button>
                  )}
                  {onOpenDemo && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setOpsOpen(false);
                        onOpenDemo();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-ink-2 transition-colors hover:bg-white/10"
                    >
                      <FilmSlate size={14} weight="bold" />
                      <span>Master Demo (V)</span>
                    </button>
                  )}
                  <a
                    href={TIP_JAR_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      soundEngine.playClick();
                      setOpsOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-amber-400 transition-colors hover:bg-amber-400/10"
                  >
                    <Heart size={14} weight="fill" />
                    <span>Tip Jar (Support)</span>
                  </a>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}

        {hasTacticalOps && <RecordDemoButton />}

        <AudioButton />

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onOpenShortcuts();
            }}
            className="press glass-pill hidden size-7 items-center justify-center rounded-full font-mono text-[12px] font-bold text-ink-3 transition-colors hover:bg-white/10 hover:text-ink md:flex"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            ?
          </button>
        )}

        <nav className="glass-pill flex items-center gap-0.5 rounded-full p-0.5">
          <Suspense fallback={<NavLinks pathname={null} />}>
            <ActiveNavLinks />
          </Suspense>
          <a
            href={TIP_JAR_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 font-mono text-[11px] font-bold text-amber-400 transition-colors hover:bg-amber-400/10 hover:text-amber-300 sm:flex"
            title="Support development via Tip Jar"
            aria-label="Tip Jar"
          >
            <Heart size={12} weight="fill" className="text-amber-400" />
            <span className="hidden min-[1600px]:inline">TIP JAR</span>
          </a>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden size-7 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-white/[0.07] hover:text-ink sm:flex"
            aria-label="Source code on GitHub"
          >
            <GithubIcon className="size-[15px]" />
          </a>
          {ACCOUNTS ? <AuthButton /> : null}
        </nav>
      </div>
    </header>
  );
}
