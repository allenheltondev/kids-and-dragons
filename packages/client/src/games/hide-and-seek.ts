/** Hide and Seek round (#806): find your buddy in an authored hiding spot.
 * Pure: no fetch, no gameplay writes, inputs are never mutated. Taps are
 * painting-relative (0..1), so resizing or rotating keeps the spot and progress. */
import { isTapOnSpot, type CatalogEntry, type HidingSpot } from "./hiding-spots";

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
  /** Always present: the round is solvable with reduced motion and sound off. */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  viewport: Viewport | null;
  canReplay: boolean;
}
export type StartResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };
export interface SeekerView {
  phase: HideAndSeekPhase; setting: CatalogEntry; friend: CatalogEntry;
  misses: number; hintLevel: 0 | 1 | 2; feedback: string;
  hintArea: string | null;
  revealedSpot: { id: string; label: string; x: number; y: number } | null;
  canReplay: boolean;
}

const MISS_LINES = [
  "Not here. Try another spot!",
  "Nope, keep looking. You can do it!",
  "Almost! Look somewhere else.",
];
const copy = <T extends object>(v: T): T => ({ ...v });
const usable = (e?: CatalogEntry | null) => !!e && typeof e.id === "string" && e.id !== "";
const usableSpot = (s?: HidingSpot | null) => !!s && typeof s.id === "string" && s.id !== "" && Number.isFinite(s.x) && Number.isFinite(s.y);

function intro(friend: CatalogEntry, setting: CatalogEntry): string {
  return `Find ${friend.name} hiding in ${setting.name}. Tap the picture to look!`;
}

export function startHideAndSeek(input: HideAndSeekInput): StartResult {
  if (!input || !usable(input.setting)) return { ok: false, reason: "missing-setting" };
  if (!usable(input.friend)) return { ok: false, reason: "missing-friend" };
  if (!usableSpot(input.spot)) return { ok: false, reason: "missing-spot" };
  const setting = copy(input.setting!), friend = copy(input.friend!), spot = copy(input.spot!);
  return { ok: true, state: {
    phase: "searching", setting, friend, spot, misses: 0, hintLevel: 0,
    feedback: intro(friend, setting),
    reducedMotion: input.reducedMotion === true, soundOff: input.soundOff === true,
    viewport: null, canReplay: false,
  } };
}

export function tapHideAndSeek(state: HideAndSeekState, tap: { x: number; y: number }): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (!tap || !Number.isFinite(tap.x) || !Number.isFinite(tap.y)) return state;
  if (isTapOnSpot(state.spot, tap))
    return { ...state, phase: "found", canReplay: true, feedback: `You found ${state.friend.name} at ${state.spot.label}! Want to play again?` };
  const misses = state.misses + 1;
  const hint = state.hintLevel === 0 ? " Need a hint? Ask for one." : "";
  return { ...state, misses, feedback: MISS_LINES[(misses - 1) % MISS_LINES.length]! + hint };
}

export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  if (state.hintLevel === 0)
    return { ...state, hintLevel: 1, feedback: `Hint: ${state.friend.name} is hiding ${state.spot.area}.` };
  return { ...state, hintLevel: 2, feedback: `Hint: ${state.friend.name} is hiding at ${state.spot.label}. Tap it!` };
}

/** Start another round once the friend is found; otherwise the round is unchanged. */
export function replayHideAndSeek(state: HideAndSeekState, next: { setting?: CatalogEntry | null; friend?: CatalogEntry | null; spot?: HidingSpot | null }): HideAndSeekState {
  if (state.phase !== "found") return state;
  const r = startHideAndSeek({ ...next, reducedMotion: state.reducedMotion, soundOff: state.soundOff });
  return r.ok ? { ...r.state, viewport: state.viewport } : state;
}

export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", canReplay: false, feedback: "Okay, we can play again later." };
}

/** Rotation or resize: only the viewport changes; spot and progress are kept. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: Viewport): HideAndSeekState {
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return state;
  return { ...state, viewport: copy(viewport) };
}

/** What the screen may know: no spot id or label before hint 2 or found. */
export function seekerView(state: HideAndSeekState): SeekerView {
  const reveal = state.phase === "found" || state.hintLevel >= 2;
  const { spot } = state;
  return {
    phase: state.phase, setting: copy(state.setting), friend: copy(state.friend),
    misses: state.misses, hintLevel: state.hintLevel, feedback: state.feedback,
    hintArea: state.hintLevel >= 1 || state.phase === "found" ? spot.area : null,
    revealedSpot: reveal ? { id: spot.id, label: spot.label, x: spot.x, y: spot.y } : null,
    canReplay: state.canReplay,
  };
}
