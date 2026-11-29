"use client";

import { create } from "zustand";

import type { IncidentStatus, IncidentType } from "@/lib/types";
import { useAccess } from "@/stores/access";
import { INCIDENT_STATUSES } from "@/lib/incident-view";

export type TimeWindow = "24h" | "7d" | "30d";
export type RailTab = "incidents" | "exploited" | "malware" | "outages" | "wire" | "c2";

export interface WargameSimState {
  active: boolean;
  scenarioId: string;
  code: string;
  title: string;
  coords: [number, number];
  mitigated: boolean;
  step: number;
}

export interface ReconTargetState {
  domain: string;
  coords: [number, number];
  score: number;
  grade: string;
}

export interface ReplayState {
  active: boolean;
  playing: boolean;
  progress: number;
  speed: number;
}

interface SituationState {
  selectedId: string | null;
  selectedCve: string | null;
  selectedActor: string | null;
  selectedC2Id: string | null;
  actorFilter: string | null;
  hoveredId: string | null;
  window: TimeWindow;
  statuses: Set<IncidentStatus>;
  types: Set<IncidentType> | null;
  country: string | null;
  tab: RailTab;
  cinema: boolean;
  tacticalCrt: boolean;
  layers: { incidents: boolean; countries: boolean; outages: boolean; arcs: boolean; cables: boolean; ballistics: boolean; botnets: boolean; grid: boolean; satellites: boolean; terminator: boolean };
  selectedSatellite: string | null;
  railOpen: boolean;
  wargameSim: WargameSimState | null;
  reconTarget: ReconTargetState | null;
  replay: ReplayState;
  amIAffectedOpen: boolean;
  amIAffectedTarget: string | null;
  threatRadarOpen: boolean;
  threatMatrixOpen: boolean;
  select: (id: string | null) => void;
  selectCve: (cve: string | null) => void;
  selectActor: (actor: string | null) => void;
  selectC2: (id: string | null) => void;
  setActorFilter: (actor: string | null) => void;
  hover: (id: string | null) => void;
  setWindow: (window: TimeWindow) => void;
  toggleStatus: (status: IncidentStatus) => void;
  setCountry: (country: string | null) => void;
  setTab: (tab: RailTab) => void;
  setCinema: (on: boolean) => void;
  toggleTacticalCrt: () => void;
  toggleLayer: (layer: keyof SituationState["layers"]) => void;
  setRailOpen: (open: boolean) => void;
  setWargameSim: (sim: WargameSimState | null) => void;
  setReconTarget: (target: ReconTargetState | null) => void;
  setReplay: (update: Partial<ReplayState> | null) => void;
  setAmIAffectedOpen: (open: boolean) => void;
  setAmIAffectedTarget: (target: string | null) => void;
  setThreatRadarOpen: (open: boolean) => void;
  setThreatMatrixOpen: (open: boolean) => void;
  selectSatellite: (name: string | null) => void;
}

export const useSituation = create<SituationState>((set, get) => ({
  selectedId: null,
  selectedCve: null,
  selectedActor: null,
  selectedC2Id: null,
  selectedSatellite: null,
  actorFilter: null,
  hoveredId: null,
  window: "7d",
  statuses: new Set<IncidentStatus>(INCIDENT_STATUSES),
  types: null,
  country: null,
  // Vulnerabilities first: what to patch is the question most visitors arrive with.
  tab: "exploited",
  cinema: false,
  tacticalCrt: false,
  layers: { incidents: true, countries: true, outages: true, arcs: true, cables: true, ballistics: true, botnets: true, grid: true, satellites: true, terminator: true },
  railOpen: true,
  wargameSim: null,
  reconTarget: null,
  replay: { active: false, playing: false, progress: 0, speed: 1 },
  amIAffectedOpen: false,
  amIAffectedTarget: null,
  threatRadarOpen: false,
  threatMatrixOpen: false,
  // Opening a dossier checks the free allowance: a few a day without an account, then Titan Cyber Command asks for a Valyu sign-in.
  select: (id) => {
    if (id && id !== get().selectedId && !useAccess.getState().allowOpen(`i:${id}`)) return;
    set({ selectedId: id, selectedCve: null, selectedActor: null, selectedC2Id: null, selectedSatellite: null });
  },
  selectCve: (cve) => {
    if (cve && cve !== get().selectedCve && !useAccess.getState().allowOpen(`cve:${cve}`)) return;
    set({ selectedCve: cve, selectedId: null, selectedActor: null, selectedC2Id: null, selectedSatellite: null });
  },
  selectActor: (actor) => set({ selectedActor: actor }),
  selectC2: (c2Id) => set({ selectedC2Id: c2Id, selectedId: null, selectedCve: null, selectedActor: null, selectedSatellite: null }),
  setActorFilter: (actor) => set({ actorFilter: actor }),
  hover: (id) => set({ hoveredId: id }),
  setWindow: (window) => set({ window }),
  toggleStatus: (status) =>
    set((state) => {
      const next = new Set(state.statuses);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return { statuses: next };
    }),
  setCountry: (country) => set({ country }),
  setTab: (tab) => set({ tab }),
  setCinema: (cinema) => set({ cinema, selectedCve: null }),
  toggleTacticalCrt: () => set((state) => ({ tacticalCrt: !state.tacticalCrt })),
  toggleLayer: (layer) => set((state) => ({ layers: { ...state.layers, [layer]: !state.layers[layer] } })),
  setRailOpen: (railOpen) => set({ railOpen }),
  setWargameSim: (wargameSim) => set({ wargameSim }),
  setReconTarget: (reconTarget) => set({ reconTarget }),
  setReplay: (update) =>
    set((state) => ({
      replay: update === null ? { active: false, playing: false, progress: 0, speed: 1 } : { ...state.replay, ...update },
    })),
  setAmIAffectedOpen: (open) => set({ amIAffectedOpen: open }),
  setAmIAffectedTarget: (target) => set({ amIAffectedTarget: target }),
  setThreatRadarOpen: (open) => set({ threatRadarOpen: open }),
  setThreatMatrixOpen: (open) => set({ threatMatrixOpen: open }),
  selectSatellite: (satellite) =>
    set({ selectedSatellite: satellite, selectedId: null, selectedCve: null, selectedActor: null, selectedC2Id: null }),
}));

export const WINDOW_MS: Record<TimeWindow, number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};
