/**
 * Hide and Seek (#806, epic #801): find your buddy hiding in a painting.
 *
 * Pure round logic: no fetch, no gameplay writes, inputs never mutated.
 * The round deals a friend and an authored hiding spot in a visited setting
 * (#805); the child taps the painting to search. A miss is gentle and the
 * round continues; a hit (generous tap per #805) reveals the whole friend.
 * Hints narrow the area first, then point to the hiding place, capped at two.
 */

import type { CatalogEntry, HidingSpot } from "./hiding-spots";
import { isTapOnSpot, spotPlacement } from "./hiding-spots";

export type { CatalogEntry, HidingSpot };

export type HideAndSeekPhase = "searching" | "found" | "exited";

export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: 0 | 1 | 2;
  /** Text feedback always present, so the round is solvable with reduced motion and sound off. */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  viewport: { width: number; height: number } | null;
}

export type StartHideAndSeekResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

export interface HideAndSeekView {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  misses: number;
  hintLevel: 0 | 1 | 2;
  feedback: string;
  /** The area hint, only after hint 1. */
  hintArea: string | null;
  /** The hiding place, only after hint 2 or once found. */
  revealedSpot: { id: string; label: string } | null;
  canReplay: boolean;
}

const MISS_LINES = [
  "Not there. Keep looking!",
  "Just leaves and shadows. Try somewhere else.",
  "Nope! Your buddy is still hiding.",
  "Close! Look a little further.",
];

function missFeedback(misses: number): string {
  return MISS_LINES[misses % MISS_LINES.length]!;
}

function foundFeedback(friend: CatalogEntry): string {
  return `You found ${friend.name}! What a hider.`;
}

function areaHint(spot: HidingSpot): string {
  return `Look ${spot.area}.`;
}

function placeHint(state: HideAndSeekState): string {
  return `Psst! ${state.friend.name} is hiding in ${state.spot.label}!`;
}

/** Start a round. Missing setting, friend or spot is reported, never guessed. */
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
      setting: { ...input.setting },
      friend: { ...input.friend },
      spot: { ...input.spot },
      misses: 0,
      hintLevel: 0,
      feedback: `Find ${input.friend.name}! Tap the painting to search.`,
      reducedMotion: input.reducedMotion ?? false,
      soundOff: input.soundOff ?? false,
      viewport: null,
    },
  };
}

/** Tap the painting. A miss is gentle and the round continues; a hit reveals the friend. */
export function tapHideAndSeek(
  state: HideAndSeekState,
  tap: { x: number; y: number },
): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (isTapOnSpot(state.spot, tap)) {
    return { ...state, phase: "found", feedback: foundFeedback(state.friend) };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: missFeedback(misses) };
}

/** Ask for a hint: first narrows the area, then points to the hiding place. Capped at 2. */
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  const hintLevel = (state.hintLevel + 1) as 0 | 1 | 2;
  const feedback = hintLevel === 1 ? areaHint(state.spot) : placeHint(state);
  return { ...state, hintLevel, feedback };
}

/** Play another round with a fresh setting, friend and spot. */
export function replayHideAndSeek(
  state: HideAndSeekState,
  round: { setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot },
): HideAndSeekState {
  return {
    ...state,
    phase: "searching",
    setting: { ...round.setting },
    friend: { ...round.friend },
    spot: { ...round.spot },
    misses: 0,
    hintLevel: 0,
    feedback: `Find ${round.friend.name}! Tap the painting to search.`,
    viewport: state.viewport,
  };
}

/** Leave the round. */
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  return { ...state, phase: "exited" };
}

/** Resize or rotate: the hiding place and the progress stay; tap targets realign. */
export function resizeHideAndSeek(
  state: HideAndSeekState,
  viewport: { width: number; height: number },
): HideAndSeekState {
  return { ...state, viewport: { ...viewport } };
}

/**
 * The view the seeker sees. It never leaks the spot id or label before
 * hint 2 or a find: hint 1 names only the area, hint 2 names the place.
 */
export function seekerView(state: HideAndSeekState): HideAndSeekView {
  const revealed = state.hintLevel >= 2 || state.phase === "found";
  return {
    phase: state.phase,
    setting: { ...state.setting },
    friend: { ...state.friend },
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: state.hintLevel >= 1 ? state.spot.area : null,
    revealedSpot: revealed ? { id: state.spot.id, label: state.spot.label } : null,
    canReplay: state.phase === "found",
  };
}

/** Where the peeking figure and its generous tap box sit in the viewport.
 * Used by the painting UI; the round logic itself is viewport-independent. */
export function seekerPlacement(
  state: HideAndSeekState,
  viewport: { width: number; height: number },
): ReturnType<typeof spotPlacement> {
  return spotPlacement(state.spot, viewport);
}
