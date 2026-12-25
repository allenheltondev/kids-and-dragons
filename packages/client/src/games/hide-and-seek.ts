/**
 * Hide and Seek (#806, epic #801): a solo round in which the child searches a
 * painting by tapping for their buddy.
 *
 * This module is the round's rules and nothing else. It is pure: no fetch, no
 * writes, no timers, and no input is mutated; every call returns a new state
 * (or the same state object when nothing changes). The painting and the sound
 * live in HideAndSeekRound.tsx, which reads `seekerView` and asks the state
 * what to do next.
 *
 * Spoiler rule: until the child asks for hint 2 or finds the buddy, the view
 * carries no spot id and no spot label. The first hint narrows the search to
 * the spot's authored area (a word or two, and a region of the picture); the
 * second points at the hiding place.
 *
 * Coordinates are painting-relative (0..1 of the picture's own width and
 * height), as #805 authored them. The viewport only decides where the picture
 * sits on screen; it never decides where a spot is, so resizing or rotating
 * keeps the spot, the misses and the hints.
 *
 * Reduced motion and sound off change how a round is shown, never whether it
 * can be solved: every event that matters is also written in `feedback`.
 */
import { isTapOnSpot, type HidingSpot, type CatalogEntry } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";
export type HintLevel = 0 | 1 | 2;
export interface Viewport { width: number; height: number }
/** A point in painting-relative coordinates, 0..1 on each axis. */
export interface PaintingPoint { x: number; y: number }
/** A box in painting-relative coordinates: where the search is narrowed to. */
export interface PaintingBox { left: number; top: number; width: number; height: number }

export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: HintLevel;
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  /** The screen the picture is shown on; null until the screen has been measured. */
  viewport: Viewport | null;
  /** Found rounds offer another round; a search still on, or exited, does not. */
  canReplay: boolean;
}

export interface HideAndSeekStart {
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  reducedMotion?: boolean;
  soundOff?: boolean;
}

export type StartHideAndSeekResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

/** What the painting view may show. Contains no spot id or label before hint 2 or the find. */
export interface SeekerView {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  misses: number;
  hintLevel: HintLevel;
  feedback: string;
  hintArea: PaintingBox | null;
  revealedSpot: (PaintingPoint & { label: string }) | null;
  canReplay: boolean;
}

/** The phone the round is sized for until the screen has been measured. */
export const DEFAULT_VIEWPORT: Viewport = { width: 390, height: 844 };

const MISS_LINES = [
  "Not there. Keep looking!",
  "Almost! Have another look.",
  "Not quite. Look somewhere else!",
];

const copy = {
  start: (friend: string) => `Where is ${friend} hiding? Tap the picture to look.`,
  miss: (misses: number) => MISS_LINES[(Math.max(1, misses) - 1) % MISS_LINES.length]!,
  area: (area: string) => `Here is a clue: look ${area}.`,
  label: (friend: string, label: string) => `${friend} is hiding in ${label}! Tap there to find them.`,
  found: (friend: string) => `You found ${friend}! Well done!`,
  exited: "Back to camp. Bye for now!",
};

const isFinitePoint = (p: { x: number; y: number }): boolean =>
  Number.isFinite(p.x) && Number.isFinite(p.y);

const isViewport = (v: Viewport): boolean =>
  Number.isFinite(v.width) && Number.isFinite(v.height) && v.width > 0 && v.height > 0;

/** The one-line name of a setting or friend a state keeps: a copy, so no caller's object is held or changed. */
const entry = (e: CatalogEntry): CatalogEntry => ({ id: e.id, name: e.name, art: e.art });

/** Hint 1's box: the third of the picture (a 3 by 3 grid) that holds the spot. */
export function hintBox(spot: HidingSpot): PaintingBox {
  const col = Math.min(2, Math.max(0, Math.floor(spot.x * 3)));
  const row = Math.min(2, Math.max(0, Math.floor(spot.y * 3)));
  return { left: col / 3, top: row / 3, width: 1 / 3, height: 1 / 3 };
}

function roundFrom(
  input: { setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot },
  keep: Pick<HideAndSeekState, "reducedMotion" | "soundOff" | "viewport">,
): HideAndSeekState {
  return {
    phase: "searching",
    setting: entry(input.setting),
    friend: entry(input.friend),
    spot: { ...input.spot },
    misses: 0,
    hintLevel: 0,
    feedback: copy.start(input.friend.name),
    reducedMotion: keep.reducedMotion,
    soundOff: keep.soundOff,
    viewport: keep.viewport,
    canReplay: false,
  };
}

/** Begins a round. Names what is missing, and nothing else, when it cannot. */
export function startHideAndSeek(input: HideAndSeekStart): StartHideAndSeekResult {
  if (!input?.setting) return { ok: false, reason: "missing-setting" };
  if (!input.friend) return { ok: false, reason: "missing-friend" };
  if (!input.spot) return { ok: false, reason: "missing-spot" };
  return {
    ok: true,
    state: roundFrom(input, {
      reducedMotion: input.reducedMotion === true,
      soundOff: input.soundOff === true,
      viewport: null,
    }),
  };
}

/**
 * A tap on the picture, in painting-relative coordinates. A tap that lands on
 * the spot (the generous tap radius of #805) finds the friend; any other tap is
 * a gentle miss and the round goes on. Taps after the find or after exit change
 * nothing.
 */
export function tapHideAndSeek(state: HideAndSeekState, tap: PaintingPoint): HideAndSeekState {
  if (state.phase !== "searching" || !isFinitePoint(tap)) return state;
  if (isTapOnSpot(state.spot, tap)) {
    return { ...state, phase: "found", feedback: copy.found(state.friend.name), canReplay: true };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: copy.miss(misses) };
}

/**
 * The next hint: the first narrows to the spot's area, the second points at
 * the hiding place. Capped at two; asking again changes nothing.
 */
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  if (state.hintLevel === 0) {
    return { ...state, hintLevel: 1, feedback: copy.area(state.spot.area) };
  }
  return { ...state, hintLevel: 2, feedback: copy.label(state.friend.name, state.spot.label) };
}

/** Leaves the round from any phase. An exited round takes no more taps or hints. */
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", feedback: copy.exited, canReplay: false };
}

/**
 * Another round with a new spot, from any phase (the shell's Play again works
 * mid-search too). The setting and friend default to the round's own, and the
 * screen and the sound and motion choices carry over. With no spot to hide the
 * friend in, nothing changes.
 */
export function replayHideAndSeek(
  state: HideAndSeekState,
  next: { setting?: CatalogEntry; friend?: CatalogEntry; spot: HidingSpot },
): HideAndSeekState {
  if (!next?.spot) return state;
  return roundFrom(
    { setting: next.setting ?? state.setting, friend: next.friend ?? state.friend, spot: next.spot },
    { reducedMotion: state.reducedMotion, soundOff: state.soundOff, viewport: state.viewport },
  );
}

/** The screen the picture is shown on changed (a resize or a rotation). The round itself is kept. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: Viewport): HideAndSeekState {
  if (!viewport || !isViewport(viewport)) return state;
  return { ...state, viewport: { width: viewport.width, height: viewport.height } };
}

/**
 * What the painting view shows. Before hint 2 and before the find, neither the
 * spot's id nor its label is in it, and the hint box is only there once hint 1
 * has been given.
 */
export function seekerView(state: HideAndSeekState): SeekerView {
  const revealed = state.hintLevel >= 2 || state.phase === "found";
  return {
    phase: state.phase,
    setting: entry(state.setting),
    friend: entry(state.friend),
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: state.hintLevel >= 1 ? hintBox(state.spot) : null,
    revealedSpot: revealed ? { x: state.spot.x, y: state.spot.y, label: state.spot.label } : null,
    canReplay: state.canReplay,
  };
}

/* --- Placement: where the picture and the friend sit on a screen. Pure, so it can be tested. --- */

/**
 * The picture shown whole (letterboxed, never cropped) inside a screen, so no
 * hiding spot can be cut off on a phone held upright. All fractions of the screen.
 */
export function paintingRect(viewport: Viewport, aspect: number): PaintingBox {
  const screenAspect = viewport.width / Math.max(1, viewport.height);
  if (screenAspect > aspect) {
    const width = aspect / screenAspect;
    return { left: (1 - width) / 2, top: 0, width, height: 1 };
  }
  const height = screenAspect / aspect;
  return { left: 0, top: (1 - height) / 2, width: 1, height };
}

/** A screen point (fractions of the screen) as painting-relative coordinates; null outside the picture. */
export function screenToPainting(viewport: Viewport, screen: PaintingPoint, aspect: number): PaintingPoint | null {
  const rect = paintingRect(viewport, aspect);
  const x = (screen.x - rect.left) / rect.width;
  const y = (screen.y - rect.top) / rect.height;
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
  return { x, y };
}

/** A painting-relative point as a screen point (fractions of the screen). */
export function paintingToScreen(viewport: Viewport, point: PaintingPoint, aspect: number): PaintingPoint {
  const rect = paintingRect(viewport, aspect);
  return { x: rect.left + point.x * rect.width, y: rect.top + point.y * rect.height };
}

/**
 * The friend, peeking out of the spot. The visible top part ends at the spot's
 * centre and `clipBottom` (0..1) of the figure is hidden by the picture. The
 * tap target is the spot's own generous box, centred on the same point.
 */
export function figurePlacement(
  spot: HidingSpot,
  viewport: Viewport,
  aspect: number,
): { centre: PaintingPoint; left: number; top: number; width: number; height: number; clipBottom: number } {
  const rect = paintingRect(viewport, aspect);
  const centre = paintingToScreen(viewport, { x: spot.x, y: spot.y }, aspect);
  const width = rect.width * 0.18;
  const height = rect.height * 0.24;
  return {
    centre,
    left: centre.x - width / 2,
    top: centre.y - height * (1 - spot.occlusion),
    width,
    height,
    clipBottom: spot.occlusion,
  };
}

/** A painting-relative box as a box on the screen (fractions of the screen). */
export function paintingBoxToScreen(viewport: Viewport, box: PaintingBox, aspect: number): PaintingBox {
  const rect = paintingRect(viewport, aspect);
  return {
    left: rect.left + box.left * rect.width,
    top: rect.top + box.top * rect.height,
    width: box.width * rect.width,
    height: box.height * rect.height,
  };
}
