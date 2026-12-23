/**
 * Hide and Seek (#806, epic #801): find your buddy hiding in a visited painting.
 *
 * A solo round: the child sees a picture of whom to find, then searches the
 * painting by tapping. Every rule here is pure — no fetch, no gameplay writes,
 * inputs are never mutated. The painting UI (rubric-graded separately) reads
 * `seekerView` for everything it may show and never touches the spot before
 * the hints reveal it.
 *
 * Spots are the authored ones from #805 (`hiding-spots.ts`): each has painting-
 * relative coordinates (0..1), a generous tap radius and an `area` phrase that
 * narrows the search without naming the hiding place.
 *
 * Spoiler rule: the spot's id and label stay hidden until hint 2 or a hit.
 * Hint 1 narrows to the spot's `area` only; hint 2 points to the hiding place.
 * Hints are capped at 2. A miss gives gentle feedback and the round continues;
 * a hit (generous tap per #805) reveals the whole friend and offers another
 * round. Rotation preserves the hiding place and keeps tap targets aligned:
 * the spot lives in painting coordinates, the viewport separately, and the
 * UI derives placement from both. Taps after found or exited are no-ops.
 * Text feedback is always present, so a round stays solvable with reduced
 * motion and sound off.
 */

import { isTapOnSpot, type HidingSpot } from "./hiding-spots";

/** A setting or friend the round is about: id, name and picture from the #802 catalog. */
export interface SeekEntry {
  id: string;
  name: string;
  art: string | null;
}

export type SeekPhase = "searching" | "found" | "exited";

export interface HideAndSeekState {
  phase: SeekPhase;
  setting: SeekEntry;
  friend: SeekEntry;
  /** The authored hiding place, in painting-relative coordinates (0..1). */
  spot: HidingSpot;
  misses: number;
  /** 0: no hint, 1: area narrowed, 2: hiding place pointed to. Capped at 2. */
  hintLevel: 0 | 1 | 2;
  /** Text feedback, always present, so the round reads with reduced motion and sound off. */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  /** The viewport the painting is drawn in, for placement; null until first resize. */
  viewport: { width: number; height: number } | null;
}

export type StartResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

/** Everything the painting UI may show: no spot id or label before hint 2 or a hit. */
export interface SeekerView {
  phase: SeekPhase;
  setting: SeekEntry;
  friend: SeekEntry;
  misses: number;
  hintLevel: 0 | 1 | 2;
  feedback: string;
  /** The spot's area phrase, after hint 1; null before. */
  hintArea: string | null;
  /** The spot's label, after hint 2 or a hit; null before. */
  revealedSpot: string | null;
  /** Whether another round can be offered: true once the friend is found. */
  canReplay: boolean;
}

const MISS_LINES = [
  "Not there yet. Keep looking!",
  "Almost! Try somewhere else in the painting.",
  "Keep searching. You can do it!",
] as const;

function missFeedback(misses: number): string {
  if (misses >= 3) return "Need a hint? Tap the hint button and we will narrow it down.";
  return MISS_LINES[(misses - 1) % MISS_LINES.length]!;
}

/** Start a solo round. Missing setting, friend or spot is reported, never guessed. */
export function startHideAndSeek(input: {
  setting: SeekEntry | null | undefined;
  friend: SeekEntry | null | undefined;
  spot: HidingSpot | null | undefined;
  reducedMotion?: boolean;
  soundOff?: boolean;
}): StartResult {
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
      feedback: `Can you find ${input.friend.name} hiding in ${input.setting.name}?`,
      reducedMotion: input.reducedMotion ?? false,
      soundOff: input.soundOff ?? false,
      viewport: null,
    },
  };
}

/**
 * Tap the painting at painting-relative coordinates (0..1). A tap within the
 * spot's generous radius (#805) is a hit: the round is found. Any other tap is
 * a miss: gentle feedback, the round continues. Taps after found or exited are
 * no-ops. The input state is never mutated.
 */
export function tapHideAndSeek(
  state: HideAndSeekState,
  tap: { x: number; y: number },
): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (isTapOnSpot(state.spot, tap)) {
    return {
      ...state,
      phase: "found",
      feedback: `You found ${state.friend.name} hiding ${state.spot.label}!`,
    };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: missFeedback(misses) };
}

/**
 * Ask for a hint. Hint 1 narrows to the spot's area only; hint 2 points to the
 * hiding place itself. Capped at 2. No hint after found or exited.
 */
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (state.hintLevel >= 2) return state;
  if (state.hintLevel === 0) {
    return { ...state, hintLevel: 1, feedback: `Look ${state.spot.area}.` };
  }
  return { ...state, hintLevel: 2, feedback: `It's ${state.spot.label}!` };
}

/**
 * Offer another round with a new setting, friend and spot. Preserves reduced
 * motion, sound off and the current viewport; resets misses, hints and phase.
 */
export function replayHideAndSeek(
  state: HideAndSeekState,
  input: { setting: SeekEntry; friend: SeekEntry; spot: HidingSpot },
): StartResult {
  const result = startHideAndSeek({
    ...input,
    reducedMotion: state.reducedMotion,
    soundOff: state.soundOff,
  });
  if (!result.ok) return result;
  return { ok: true, state: { ...result.state, viewport: state.viewport } };
}

/** Leave the round. Taps and hints after this are no-ops. */
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", feedback: "Thanks for playing! Come back soon to find your buddy again." };
}

/**
 * The painting changed size (rotation, resize). The hiding place stays where it
 * is in painting coordinates and misses and hints are preserved, so tap targets
 * stay aligned with what the child sees.
 */
export function resizeHideAndSeek(
  state: HideAndSeekState,
  viewport: { width: number; height: number },
): HideAndSeekState {
  return { ...state, viewport: { ...viewport } };
}

/**
 * The spoiler-safe projection for the painting UI. The spot's id and label are
 * never present before hint 2 or a hit: `hintArea` carries only the area phrase
 * after hint 1, and `revealedSpot` the label only after hint 2 or a hit.
 */
export function seekerView(state: HideAndSeekState): SeekerView {
  const revealed = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase,
    setting: state.setting,
    friend: state.friend,
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: state.hintLevel >= 1 ? state.spot.area : null,
    revealedSpot: revealed ? state.spot.label : null,
    canReplay: state.phase === "found",
  };
}
