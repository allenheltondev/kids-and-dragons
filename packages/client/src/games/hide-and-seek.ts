/** Solo Hide and Seek round (#806). Pure state; seeker view never spoils. */
import type { CatalogEntry } from "./game-picker";
import { isTapOnSpot, type HidingSpot } from "./hiding-spots";
export interface HideAndSeekState {
  phase: "searching" | "found" | "exited";
  setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot;
  misses: number; hintLevel: 0 | 1 | 2; feedback: string;
  reducedMotion: boolean; soundOff: boolean;
  viewport: { width: number; height: number } | null;
}
export type StartResult = { ok: true; state: HideAndSeekState } | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };
export function startHideAndSeek(input: {
  setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null;
  reducedMotion?: boolean; soundOff?: boolean;
}): StartResult {
  if (!input.setting) return { ok: false, reason: "missing-setting" };
  if (!input.friend) return { ok: false, reason: "missing-friend" };
  if (!input.spot) return { ok: false, reason: "missing-spot" };
  return { ok: true, state: {
    phase: "searching", setting: input.setting, friend: input.friend, spot: input.spot,
    misses: 0, hintLevel: 0, feedback: `Can you find ${input.friend.name}? Tap where you think they are hiding.`,
    reducedMotion: !!input.reducedMotion, soundOff: !!input.soundOff, viewport: null,
  }};
}
const GENTLE = ["Not there — keep looking!", "Good try! Look somewhere else.", "Nope, not hiding there. You can do it!"];
export function tapHideAndSeek(state: HideAndSeekState, tap: { x: number; y: number }): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (isTapOnSpot(state.spot, tap))
    return { ...state, phase: "found", feedback: `You found ${state.friend.name}!` };
  const misses = state.misses + 1;
  return { ...state, misses, feedback: GENTLE[(misses - 1) % GENTLE.length]! };
}
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  const hintLevel = (state.hintLevel + 1) as 1 | 2;
  return { ...state, hintLevel,
    feedback: hintLevel === 1 ? `Hint: look ${state.spot.area}.` : `Hint: look by ${state.spot.label}.` };
}
export function replayHideAndSeek(state: HideAndSeekState, next: { setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot }): HideAndSeekState {
  const r = startHideAndSeek({ ...next, reducedMotion: state.reducedMotion, soundOff: state.soundOff });
  return r.ok ? r.state : state;
}
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  return { ...state, phase: "exited", feedback: "" };
}
export function resizeHideAndSeek(state: HideAndSeekState, viewport: { width: number; height: number }): HideAndSeekState {
  return { ...state, viewport: { ...viewport } }; // rotation preserves the hiding place
}
export interface SeekerView {
  phase: HideAndSeekState["phase"]; setting: CatalogEntry; friend: CatalogEntry;
  misses: number; hintLevel: number; feedback: string;
  hintArea: string | null; revealedSpot: HidingSpot | null; canReplay: boolean;
}
export function seekerView(state: HideAndSeekState): SeekerView {
  const revealed = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase, setting: state.setting, friend: state.friend,
    misses: state.misses, hintLevel: state.hintLevel, feedback: state.feedback,
    hintArea: state.hintLevel >= 1 ? state.spot.area : null,
    revealedSpot: revealed ? state.spot : null,
    canReplay: state.phase === "found",
  };
}
