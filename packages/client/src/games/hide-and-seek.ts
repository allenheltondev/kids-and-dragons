/**
 * Hide and Seek (#806, epic #801): one solo round in which the child searches
 * a painting for their buddy by tapping, with two hints.
 *
 * Pure, like the rest of the camp games: no fetch, no writes, and no input is
 * mutated. Every step returns a new state, or the same state when nothing
 * changes. The painting, its authored spots and their tap radius come from
 * hiding-spots.ts (#805); a spot is only ever one of those authored spots.
 *
 * Spoiler rule: the spot's id and label stay out of the seeker's view until
 * the second hint or the find. The first hint names only a coarse cell of the
 * painting and the authored area ("on the left, by the trees").
 *
 * Feedback is always text. A round is solvable with reduced motion on and
 * sound off: nothing the child needs to know arrives as a sound or a motion.
 */

import { HIDING_SETTINGS, isTapOnSpot, type CatalogEntry, type HidingSpot } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";
export type HideAndSeekHintLevel = 0 | 1 | 2;
export interface HideAndSeekViewport { width: number; height: number }

export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: HideAndSeekHintLevel;
  /** Always present text: what the child is told right now. */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  viewport: HideAndSeekViewport;
}

/** What a round is started or replayed with: the setting, the friend to find and the spot they hide at. */
export interface HideAndSeekPick {
  setting: CatalogEntry | null | undefined;
  friend: CatalogEntry | null | undefined;
  spot: HidingSpot | null | undefined;
}
export interface HideAndSeekStartInput extends HideAndSeekPick {
  reducedMotion?: boolean;
  soundOff?: boolean;
  viewport?: HideAndSeekViewport;
}
export type HideAndSeekStartReason = "missing-setting" | "missing-friend" | "missing-spot";
export type HideAndSeekStart = { ok: true; state: HideAndSeekState } | { ok: false; reason: HideAndSeekStartReason };

/** A tap or the hiding place, in painting coordinates (0..1 of the painting's width and height). */
export interface PaintingPoint { x: number; y: number }

/** A miss this close to the spot is "so close", which is warmer than a miss far away. */
const WARM_MISS_DISTANCE = 0.3;
const DEFAULT_VIEWPORT: HideAndSeekViewport = { width: 390, height: 844 };

const who = (friend: CatalogEntry): string => (friend.name && friend.name.trim() ? friend.name : "your buddy");

const validViewport = (viewport: HideAndSeekViewport | undefined): HideAndSeekViewport | null =>
  viewport && Number.isFinite(viewport.width) && Number.isFinite(viewport.height) && viewport.width > 0 && viewport.height > 0
    ? { width: viewport.width, height: viewport.height }
    : null;

/** Starts a round. The spot must be one of the setting's authored spots (#805); anything else is refused by name. */
export function startHideAndSeek(input: HideAndSeekStartInput): HideAndSeekStart {
  const { setting, friend, spot: picked } = input;
  const painting = setting ? HIDING_SETTINGS.find((s) => s.settingId === setting.id) : undefined;
  if (!setting || !painting) return { ok: false, reason: "missing-setting" };
  if (!friend || !friend.id) return { ok: false, reason: "missing-friend" };
  const spot = picked ? painting.spots.find((s) => s.id === picked.id) : undefined;
  if (!spot) return { ok: false, reason: "missing-spot" };
  return {
    ok: true,
    state: {
      phase: "searching",
      setting,
      friend,
      spot,
      misses: 0,
      hintLevel: 0,
      feedback: `Where is ${who(friend)}? Tap the painting to look.`,
      reducedMotion: input.reducedMotion === true,
      soundOff: input.soundOff === true,
      viewport: validViewport(input.viewport) ?? DEFAULT_VIEWPORT,
    },
  };
}

/** A tap in painting coordinates. A hit within the spot's generous radius (#805) finds the friend; anything else is a gentle miss. */
export function tapHideAndSeek(state: HideAndSeekState, tap: PaintingPoint): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (!Number.isFinite(tap.x) || !Number.isFinite(tap.y)) return state;
  if (isTapOnSpot(state.spot, tap)) {
    return { ...state, phase: "found", feedback: `You found ${who(state.friend)}! Want to play again?` };
  }
  const distance = Math.hypot(tap.x - state.spot.x, tap.y - state.spot.y);
  return {
    ...state,
    misses: state.misses + 1,
    feedback: distance <= WARM_MISS_DISTANCE
      ? "So close! Look just a little closer."
      : "Not quite. Keep looking, or ask for a hint.",
  };
}

/** Hint 1 narrows to the spot's area; hint 2 points to the hiding place. Capped at 2. */
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  if (state.hintLevel === 0) return { ...state, hintLevel: 1, feedback: `Look ${state.spot.area}.` };
  return { ...state, hintLevel: 2, feedback: `${who(state.friend)} is hiding by ${state.spot.label}.` };
}

/** Replays with a new pick, keeping this device's motion, sound and viewport. Progress is the new round's own. */
export function replayHideAndSeek(state: HideAndSeekState, pick: HideAndSeekPick): HideAndSeekStart {
  return startHideAndSeek({
    ...pick,
    reducedMotion: state.reducedMotion,
    soundOff: state.soundOff,
    viewport: state.viewport,
  });
}

/** Leaves the round. Nothing is taken or written; taps, hints and finds after this are no-ops. */
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", feedback: "Back to camp. Come and play again soon!" };
}

/** A rotation or resize: the spot, the misses and the hints all carry over. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: HideAndSeekViewport): HideAndSeekState {
  const next = validViewport(viewport);
  if (!next || (next.width === state.viewport.width && next.height === state.viewport.height)) return state;
  return { ...state, viewport: next };
}

/** The first hint's area: one cell of a 3 by 3 grid over the painting, in painting coordinates, with the authored words for it. */
export interface HideAndSeekHintArea { left: number; top: number; width: number; height: number; text: string }
/** The hiding place, once hint 2 has been given or the friend is found. */
export interface HideAndSeekRevealedSpot { id: string; label: string; x: number; y: number }

export interface HideAndSeekSeekerView {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  misses: number;
  hintLevel: HideAndSeekHintLevel;
  feedback: string;
  hintArea: HideAndSeekHintArea | null;
  revealedSpot: HideAndSeekRevealedSpot | null;
  canReplay: boolean;
}

function gridCell(spot: HidingSpot): Omit<HideAndSeekHintArea, "text"> {
  const col = Math.min(2, Math.max(0, Math.floor(spot.x * 3)));
  const row = Math.min(2, Math.max(0, Math.floor(spot.y * 3)));
  return { left: col / 3, top: row / 3, width: 1 / 3, height: 1 / 3 };
}

/** What the seeker may see. Spot id and label appear only after hint 2 or the find. */
export function seekerView(state: HideAndSeekState): HideAndSeekSeekerView {
  const searching = state.phase === "searching";
  const revealed = state.phase === "found" || (searching && state.hintLevel === 2);
  return {
    phase: state.phase,
    setting: state.setting,
    friend: state.friend,
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: searching && state.hintLevel >= 1 ? { ...gridCell(state.spot), text: state.spot.area } : null,
    revealedSpot: revealed ? { id: state.spot.id, label: state.spot.label, x: state.spot.x, y: state.spot.y } : null,
    canReplay: state.phase === "found",
  };
}

/**
 * The cover-crop a painting gets in a viewport (the same math as spotPlacement
 * in hiding-spots.ts): the visible part of the painting, in painting coordinates.
 */
function cover(viewport: HideAndSeekViewport, paintingAspect: number): { visibleW: number; visibleH: number; cropLeft: number; cropTop: number } {
  const viewAspect = viewport.width / Math.max(1, viewport.height);
  if (viewAspect < paintingAspect) {
    const visibleW = viewAspect / paintingAspect;
    return { visibleW, visibleH: 1, cropLeft: (1 - visibleW) / 2, cropTop: 0 };
  }
  const visibleH = paintingAspect / viewAspect;
  return { visibleW: 1, visibleH, cropLeft: 0, cropTop: (1 - visibleH) / 2 };
}

/** A point in painting coordinates, as a fraction of the viewport (the inverse of a cover-cropped painting). */
export function paintingToView(point: PaintingPoint, viewport: HideAndSeekViewport, paintingAspect = 16 / 9): PaintingPoint {
  const c = cover(viewport, paintingAspect);
  return { x: (point.x - c.cropLeft) / c.visibleW, y: (point.y - c.cropTop) / c.visibleH };
}

/** A tap at a fraction of the viewport, in painting coordinates: what a tap on a cover-cropped painting means. */
export function viewToPainting(fraction: PaintingPoint, viewport: HideAndSeekViewport, paintingAspect = 16 / 9): PaintingPoint {
  const c = cover(viewport, paintingAspect);
  return { x: c.cropLeft + fraction.x * c.visibleW, y: c.cropTop + fraction.y * c.visibleH };
}
