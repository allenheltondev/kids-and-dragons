/** Hide and Seek round (#806): solo search of a painting by tapping.
 * Pure: no fetch, no storage writes, inputs never mutated. Taps are painting-relative (0..1).
 * Feedback is always text, so a round is solvable with reduced motion and sound off. */
import { isTapOnSpot, spotPlacement, type CatalogEntry, type HidingSpot } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";
export interface Viewport { width: number; height: number }
export interface HideAndSeekInput {
  setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null;
  reducedMotion?: boolean; soundOff?: boolean;
}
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
  /** Figure and tap box in viewport coordinates; null until a viewport is known. */
  placement: ReturnType<typeof spotPlacement> | null;
  canReplay: boolean;
}
export type StartHideAndSeekResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

const MISS_LINES = [
  "Not there. Keep looking!",
  "Nobody here. Try somewhere else!",
  "Close, maybe? Peek somewhere new.",
];

export function startHideAndSeek(input: HideAndSeekInput = {}): StartHideAndSeekResult {
  if (!input?.setting) return { ok: false, reason: "missing-setting" };
  if (!input.friend) return { ok: false, reason: "missing-friend" };
  if (!input.spot) return { ok: false, reason: "missing-spot" };
  return {
    ok: true,
    state: {
      phase: "searching",
      setting: { ...input.setting },
      friend: { ...input.friend },
      spot: { ...input.spot },
      misses: 0,
      hintLevel: 0,
      feedback: `Find ${input.friend.name}! Tap where you think they are hiding.`,
      reducedMotion: input.reducedMotion === true,
      soundOff: input.soundOff === true,
      viewport: null,
      placement: null,
      canReplay: false,
    },
  };
}

export function tapHideAndSeek(state: HideAndSeekState, tap: { x: number; y: number }): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (!tap || !Number.isFinite(tap.x) || !Number.isFinite(tap.y)) return state;
  if (isTapOnSpot(state.spot, tap)) {
    return {
      ...state, phase: "found", canReplay: true,
      feedback: `You found ${state.friend.name} hiding by ${state.spot.label}! Want to play again?`,
    };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: MISS_LINES[(misses - 1) % MISS_LINES.length]! };
}

export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  if (state.hintLevel === 0) {
    return { ...state, hintLevel: 1, feedback: `Hint: ${state.friend.name} is hiding ${state.spot.area}.` };
  }
  return { ...state, hintLevel: 2, feedback: `Hint: look closely at ${state.spot.label}!` };
}

export function replayHideAndSeek(
  state: HideAndSeekState,
  next: { setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null },
): StartHideAndSeekResult {
  if (state.phase !== "found") return { ok: true, state };
  const r = startHideAndSeek({ ...next, reducedMotion: state.reducedMotion, soundOff: state.soundOff });
  if (r.ok && state.viewport) return { ok: true, state: resizeHideAndSeek(r.state, state.viewport) };
  return r;
}

export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", canReplay: false, feedback: "Okay, let's stop hiding for now." };
}

/** Rotation or resize: same spot and progress, only the placement is recomputed. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: Viewport): HideAndSeekState {
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return state;
  return { ...state, viewport: { ...viewport }, placement: spotPlacement(state.spot, viewport) };
}

export interface SeekerView {
  phase: HideAndSeekPhase; setting: CatalogEntry; friend: CatalogEntry;
  misses: number; hintLevel: 0 | 1 | 2; feedback: string;
  hintArea: string | null;
  revealedSpot: { label: string; x: number; y: number } | null;
  canReplay: boolean;
}
/** What the screen may show. Spot id and label stay out until hint 2 or found. */
export function seekerView(state: HideAndSeekState): SeekerView {
  const reveal = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase, setting: state.setting, friend: state.friend,
    misses: state.misses, hintLevel: state.hintLevel,
    // feedback is composed from the spot label only at hint 2 / found, so it is safe to pass on
    feedback: state.feedback,
    hintArea: state.hintLevel >= 1 || state.phase === "found" ? state.spot.area : null,
    revealedSpot: reveal ? { label: state.spot.label, x: state.spot.x, y: state.spot.y } : null,
    canReplay: state.canReplay,
  };
}
