"use client";

import { Compass, MoonStars, SunHorizon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import { useMapInstance } from "@/components/map/map-instance";
import { soundEngine } from "@/lib/audio/sound-engine";
import { cn } from "@/lib/utils";
import { useSituation } from "@/stores/situation";

export interface TheaterPreset {
  id: string;
  label: string;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

export const GLOBAL_THEATERS: TheaterPreset[] = [
  { id: "global", label: "GLOBAL", center: [10, 22], zoom: 1.85, pitch: 0, bearing: 0 },
  { id: "americas", label: "AMERICAS", center: [-96, 38], zoom: 3.4, pitch: 32, bearing: -6 },
  { id: "europe", label: "EUROPE", center: [14, 50], zoom: 3.8, pitch: 36, bearing: 4 },
  { id: "indopac", label: "INDO-PAC", center: [118, 24], zoom: 3.3, pitch: 35, bearing: -8 },
  { id: "mena", label: "MENA", center: [44, 28], zoom: 3.9, pitch: 34, bearing: 0 },
  { id: "subsea", label: "SUBSEA", center: [-36, 40], zoom: 3.0, pitch: 38, bearing: 10 },
];

/**
 * Compact geopolitical theater camera switcher & live solar terminator toggle.
 * Floats cleanly in the upper globe margin with zero overlap on HUD panels.
 */
export function TheaterBar({
  centerX,
  visible,
}: {
  centerX: number;
  visible: boolean;
}) {
  const map = useMapInstance((s) => s.map);
  const ready = useMapInstance((s) => s.ready);
  const terminator = useSituation((s) => s.layers.terminator);
  const toggleLayer = useSituation((s) => s.toggleLayer);
  const selectedId = useSituation((s) => s.selectedId);
  const selectedC2Id = useSituation((s) => s.selectedC2Id);
  const selectedSatellite = useSituation((s) => s.selectedSatellite);
  const [activeId, setActiveId] = useState<string | null>("global");

  // Clear preset highlight when operator drags manually so the pill stays honest.
  useEffect(() => {
    if (!map || !ready) return;
    const clearPreset = () => setActiveId(null);
    map.on("dragstart", clearPreset);
    return () => {
      map.off("dragstart", clearPreset);
    };
  }, [map, ready]);

  // Clear preset highlight when camera locks onto a specific incident, C2 node, or satellite.
  const displayedActiveId = selectedId || selectedC2Id || selectedSatellite ? null : activeId;

  if (!visible || !ready) return null;

  const handleJump = (theater: TheaterPreset) => {
    soundEngine.playClick();
    setActiveId(theater.id);
    if (!map) return;
    map.flyTo({
      center: theater.center,
      zoom: theater.zoom,
      pitch: theater.pitch,
      bearing: theater.bearing,
      duration: 1650,
      curve: 1.35,
      essential: true,
    });
  };

  return (
    <nav
      aria-label="Global theater camera presets"
      style={{ left: `${centerX}px` }}
      className="pointer-events-auto fixed top-[112px] z-20 hidden -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border border-white/[0.08] bg-space/88 p-0.5 font-mono text-[10px] shadow-xl backdrop-blur-xl transition-[left] duration-300 lg:flex"
    >
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap pl-2 pr-1 text-[9.5px] uppercase tracking-[0.08em] text-ink-4">
        <Compass className="size-3 shrink-0 text-cyan-400" aria-hidden />
        <span>THEATER</span>
      </span>
      {GLOBAL_THEATERS.map((theater) => (
        <button
          key={theater.id}
          type="button"
          onClick={() => handleJump(theater)}
          aria-pressed={displayedActiveId === theater.id}
          className={cn(
            "press h-6 shrink-0 whitespace-nowrap rounded-full px-2 font-bold tracking-wider transition-colors",
            displayedActiveId === theater.id
              ? "bg-white/[0.11] text-ink"
              : "text-ink-3 hover:bg-white/[0.05] hover:text-ink",
          )}
        >
          {theater.label}
        </button>
      ))}
      <span className="mx-0.5 h-3.5 w-px shrink-0 bg-white/[0.1]" aria-hidden />
      <button
        type="button"
        onClick={() => {
          soundEngine.playClick();
          toggleLayer("terminator");
        }}
        aria-pressed={terminator}
        title="Toggle real-time solar day/night terminator (D)"
        className={cn(
          "press flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 font-bold tracking-wider transition-colors",
          terminator
            ? "bg-cyan-500/20 text-cyan-300"
            : "text-ink-4 hover:bg-white/[0.05] hover:text-ink-2",
        )}
      >
        {terminator ? <MoonStars className="size-3 shrink-0" weight="fill" aria-hidden /> : <SunHorizon className="size-3 shrink-0" aria-hidden />}
        <span>SOLAR</span>
      </button>
    </nav>
  );
}
