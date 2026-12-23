/**
 * Hide and Seek (#806, epic #801): find your buddy hiding in a familiar place.
 *
 * A solo round: start with a picture of whom to find, then the child searches
 * the painting by tapping. A miss gives gentle feedback and the round continues.
 * A hint first narrows the area, then points to the hiding place on request
 * (capped at 2). A hit reveals the whole friend and offers another round.
 *
 * Pure: no fetch, zero gameplay writes, inputs unmutated. The painting UI is
 * rubric-graded; this module is the rules and state machine.
 */

import { isTapOnSpot, spotPlacement } from "./hiding-spots";
import type { CatalogEntry, HidingSpot } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";

export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: 0 | 1 | 2;
  /** Text feedback, always present (solvable reduced-motion/sound-off). */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  viewport: { width: number; height: number };
}

export type StartHideAndSeekResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

const DEFAULT_VIEWPORT = { width: 390, height: 844 };

/** Gentle feedback for a miss: the round continues, no punishment. */
const MISS_FEEDBACK = [
  "Not there, but keep looking!",
  "Almost! Try somewhere else.",
  "Good trying! Where else could they be?",
  "Nope, but you're getting warm!",
];

/** Hint 1: narrows to the spot's area only. Hint 2: points to the hiding place. */
const hintFeedback = (spot: HidingSpot, level: 1 | 2): string =>
  level === 1
    ? `Look ${spot.area}.`
    : `Your friend is hiding in ${spot.label}!`;

/** The opening line: whom to find and where they might be. */
const startFeedback = (friend: CatalogEntry): string =>
  `Can you find ${friend.name}? Tap the painting to search!`;

export function startHideAndSeek(input: {
  setting: CatalogEntry | null | undefined;
  friend: CatalogEntry | null | undefined;
  spot: HidingSpot | null | undefined;
  reducedMotion?: boolean;
  soundOff?: boolean;
}): StartHideAndSeekResult {
  if (!input.setting) return { ok: false, reason: "missing-setting" };
  if (!input.friend) return { ok: false, reason: "missing-friend" };
  if (!input.spot) return { ok: false, reason: "missing-spot" };
  return {
    ok: true,
    state: {
      phase: "searching",
      setting: input.setting,
      friend: input.friend,
      spot: input.spot,
      misses: 0,
      hintLevel: 0,
      feedback: startFeedback(input.friend),
      reducedMotion: input.reducedMotion ?? false,
      soundOff: input.soundOff ?? false,
      viewport: { ...DEFAULT_VIEWPORT },
    },
  };
}

export function tapHideAndSeek(
  state: HideAndSeekState,
  tap: { x: number; y: number },
): HideAndSeekState {
  // Taps after found or exited are no-ops.
  if (state.phase !== "searching") return state;

  if (isTapOnSpot(state.spot, tap)) {
    // A hit reveals the whole friend and offers another round.
    return {
      ...state,
      phase: "found",
      feedback: `You found ${state.friend.name}! Play again?`,
    };
  }

  // A miss gives gentle feedback; the round continues.
  const misses = state.misses + 1;
  return {
    ...state,
    misses,
    feedback: MISS_FEEDBACK[misses % MISS_FEEDBACK.length]!,
  };
}

export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (state.hintLevel >= 2) return state; // capped at 2
  const hintLevel = (state.hintLevel + 1) as 1 | 2;
  return {
    ...state,
    hintLevel,
    feedback: hintFeedback(state.spot, hintLevel),
  };
}

export function replayHideAndSeek(
  state: HideAndSeekState,
  next: { setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot },
): HideAndSeekState {
  return {
    ...state,
    phase: "searching",
    setting: next.setting,
    friend: next.friend,
    spot: next.spot,
    misses: 0,
    hintLevel: 0,
    feedback: startFeedback(next.friend),
  };
}

export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  return { ...state, phase: "exited" };
}

export function resizeHideAndSeek(
  state: HideAndSeekState,
  viewport: { width: number; height: number },
): HideAndSeekState {
  // Resize/rotation preserves spot and progress.
  return { ...state, viewport: { ...viewport } };
}

/** Spoiler-safe view: no spot id/label before hint 2 or found. */
export interface SeekerView {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  misses: number;
  hintLevel: 0 | 1 | 2;
  feedback: string;
  /** Hint 1: the area the spot is in. Null before hint 1 or after found. */
  hintArea: string | null;
  /** The hiding place's label. Null before hint 2 or before found. */
  revealedSpot: string | null;
  canReplay: boolean;
}

export function seekerView(state: HideAndSeekState): SeekerView {
  const reveal = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase,
    setting: state.setting,
    friend: state.friend,
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: state.hintLevel >= 1 && state.phase === "searching" ? state.spot.area : null,
    revealedSpot: reveal ? state.spot.label : null,
    canReplay: state.phase === "found",
  };
}

/** Placement of the peeking figure and tap box for the current viewport.
 * Used by the painting UI to keep tap targets aligned across rotation. */
export function seekerPlacement(state: HideAndSeekState): ReturnType<typeof spotPlacement> {
  return spotPlacement(state.spot, state.viewport);
}
