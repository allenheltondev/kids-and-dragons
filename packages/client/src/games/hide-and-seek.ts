/** Hide and Seek solo round (#806). Pure: no fetch, no writes, inputs never mutated.
 * Taps are relative to the painting (0..1), as in hiding-spots.ts (#805). Every
 * message is text, so a round is solvable with reduced motion and sound off. */
import { isTapOnSpot, spotPlacement, type CatalogEntry, type HidingSpot } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";
export interface Viewport { width: number; height: number }
export interface HideAndSeekInput { setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null; reducedMotion?: boolean; soundOff?: boolean }
export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: 0 | 1 | 2;
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  viewport: Viewport | null;
  /** Tap target in viewport fractions for the current viewport (aligned with the painting). */
  tapTarget: ReturnType<typeof spotPlacement> | null;
}
export type StartResult = { ok: true; state: HideAndSeekState } | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };
export interface SeekerView {
  phase: HideAndSeekPhase; setting: CatalogEntry; friend: CatalogEntry; misses: number; hintLevel: number; feedback: string;
  hintArea: string | null;
  revealedSpot: { id: string; label: string; x: number; y: number } | null;
  canReplay: boolean;
}

const MISS_LINES = [
  "Not here. Keep looking!",
  "Nobody here, but you're doing great. Try somewhere else.",
  "Almost! Look closely at the corners and edges of things.",
];

export function startHideAndSeek(input: HideAndSeekInput): StartResult {
  if (!input?.setting) return { ok: false, reason: "missing-setting" };
  if (!input.friend) return { ok: false, reason: "missing-friend" };
  if (!input.spot) return { ok: false, reason: "missing-spot" };
  return { ok: true, state: begin(input.setting, input.friend, input.spot, !!input.reducedMotion, !!input.soundOff, null) };
}

function begin(setting: CatalogEntry, friend: CatalogEntry, spot: HidingSpot, reducedMotion: boolean, soundOff: boolean, viewport: Viewport | null): HideAndSeekState {
  return {
    phase: "searching", setting, friend, spot, misses: 0, hintLevel: 0, reducedMotion, soundOff, viewport,
    feedback: `Find ${friend.name}! Tap the painting where you think they are hiding.`,
    tapTarget: viewport ? spotPlacement(spot, viewport) : null,
  };
}

export function tapHideAndSeek(state: HideAndSeekState, tap: { x: number; y: number }): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (!tap || !Number.isFinite(tap.x) || !Number.isFinite(tap.y)) return state;
  if (isTapOnSpot(state.spot, tap)) {
    return { ...state, phase: "found", feedback: `You found ${state.friend.name}, hiding by ${state.spot.label}! Play again?` };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: MISS_LINES[(misses - 1) % MISS_LINES.length]! };
}

export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (state.hintLevel === 0) return { ...state, hintLevel: 1, feedback: `Hint: ${state.friend.name} is hiding ${state.spot.area}.` };
  if (state.hintLevel === 1) return { ...state, hintLevel: 2, feedback: `Hint: ${state.friend.name} is hiding by ${state.spot.label}. Tap there!` };
  return { ...state, feedback: `${state.friend.name} is hiding by ${state.spot.label}. Tap there!` };
}

export function replayHideAndSeek(state: HideAndSeekState, next: { setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null }): HideAndSeekState {
  if (state.phase !== "found") return state;
  if (!next?.setting || !next.friend || !next.spot) return state;
  return begin(next.setting, next.friend, next.spot, state.reducedMotion, state.soundOff, state.viewport);
}

export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", feedback: "Come back and play any time!" };
}

/** Rotation or resize: the spot, misses and hints stay; only the tap target is re-placed. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: Viewport): HideAndSeekState {
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return state;
  return { ...state, viewport: { width: viewport.width, height: viewport.height }, tapTarget: spotPlacement(state.spot, viewport) };
}

export function seekerView(state: HideAndSeekState): SeekerView {
  const reveal = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase, setting: state.setting, friend: state.friend, misses: state.misses, hintLevel: state.hintLevel, feedback: state.feedback,
    hintArea: state.hintLevel >= 1 || state.phase === "found" ? state.spot.area : null,
    revealedSpot: reveal ? { id: state.spot.id, label: state.spot.label, x: state.spot.x, y: state.spot.y } : null,
    canReplay: state.phase === "found",
  };
}
