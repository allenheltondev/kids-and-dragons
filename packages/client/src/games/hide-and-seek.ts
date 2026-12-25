/**
 * Hide and Seek (#806, epic #801): a solo round in which the child searches a
 * painting for a friend by tapping.
 *
 * Pure: no fetch, no writes, and no input is ever mutated; every function
 * returns a new state (or the same one, when nothing changes). The spots and
 * their tap radii come from hiding-spots.ts (#805).
 *
 * Painting coordinates are relative to the painting (0..1). The painting is
 * fitted inside the viewport with its whole picture in view (letterboxed, never
 * cropped), so every authored spot is always on screen and reachable on any
 * phone, in either orientation. `paintingFrame` says where it sits in viewport
 * pixels, and the geometry helpers below map spots, hint areas and taps between
 * the two. A tap registers where the figure is drawn.
 *
 * Hints: hint 1 narrows the search to one third of the painting (the spot's
 * grid cell, with its area in words); hint 2 points at the hiding place. Two
 * is the cap. Before a hit, the view never carries the spot's id or label
 * (see `seekerView`).
 */
import { HIDING_SETTINGS, isTapOnSpot, type CatalogEntry, type HidingSpot } from "./hiding-spots";

export type HideAndSeekPhase = "searching" | "found" | "exited";
export type HintLevel = 0 | 1 | 2;
export interface Viewport { width: number; height: number }
export interface Point { x: number; y: number }

export interface HideAndSeekState {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  spot: HidingSpot;
  misses: number;
  hintLevel: HintLevel;
  /** Always present: what the child reads (or hears, when sound is on) about the round so far. */
  feedback: string;
  reducedMotion: boolean;
  soundOff: boolean;
  /** The viewport the round was last laid out in, or null before it is measured. */
  viewport: Viewport | null;
}

export interface StartHideAndSeekOptions {
  setting?: CatalogEntry | null;
  friend?: CatalogEntry | null;
  spot?: HidingSpot | null;
  reducedMotion?: boolean;
  soundOff?: boolean;
  viewport?: Viewport | null;
}

export type StartHideAndSeekResult =
  | { ok: true; state: HideAndSeekState }
  | { ok: false; reason: "missing-setting" | "missing-friend" | "missing-spot" };

/** A narrowed search area, in painting coordinates (hint 1). */
export interface HintArea { left: number; top: number; width: number; height: number; area: string }
/** The hiding place, in painting coordinates (revealed by hint 2 or by a find). */
export interface RevealedSpot { id: string; label: string; x: number; y: number }

export interface SeekerView {
  phase: HideAndSeekPhase;
  setting: CatalogEntry;
  friend: CatalogEntry;
  misses: number;
  hintLevel: HintLevel;
  feedback: string;
  hintArea: HintArea | null;
  revealedSpot: RevealedSpot | null;
  canReplay: boolean;
}

const MISS_FEEDBACK = [
  "Not quite there. Have another look!",
  "Almost! Keep looking, you can do it.",
  "Not in that spot. Try somewhere else, or ask for a hint.",
];

const nameOf = (friend: CatalogEntry): string => friend.name || "your buddy";

function copyOf(entry: CatalogEntry): CatalogEntry {
  return { id: entry.id, name: entry.name, art: entry.art };
}

export function startHideAndSeek(options: StartHideAndSeekOptions = {}): StartHideAndSeekResult {
  if (!options.setting?.id) return { ok: false, reason: "missing-setting" };
  if (!options.friend?.id) return { ok: false, reason: "missing-friend" };
  if (!options.spot?.id) return { ok: false, reason: "missing-spot" };
  const { setting, friend, spot } = options;
  return {
    ok: true,
    state: {
      phase: "searching",
      setting: copyOf(setting),
      friend: copyOf(friend),
      spot: { ...spot },
      misses: 0,
      hintLevel: 0,
      feedback: `Where is ${nameOf(friend)}? Tap the painting to look.`,
      reducedMotion: options.reducedMotion === true,
      soundOff: options.soundOff === true,
      viewport: options.viewport ? { width: options.viewport.width, height: options.viewport.height } : null,
    },
  };
}

/** A tap on the painting, in painting coordinates (0..1). A miss is gentle and the round goes on. */
export function tapHideAndSeek(state: HideAndSeekState, tap: Point): HideAndSeekState {
  if (state.phase !== "searching") return state;
  if (isTapOnSpot(state.spot, tap)) {
    return { ...state, phase: "found", feedback: `You found ${nameOf(state.friend)} behind ${state.spot.label}!` };
  }
  const misses = state.misses + 1;
  return { ...state, misses, feedback: MISS_FEEDBACK[(misses - 1) % MISS_FEEDBACK.length]! };
}

/** One more hint, up to two. Hint 1 names the area; hint 2 points at the hiding place. */
export function requestHint(state: HideAndSeekState): HideAndSeekState {
  if (state.phase !== "searching" || state.hintLevel >= 2) return state;
  if (state.hintLevel === 0) {
    return { ...state, hintLevel: 1, feedback: `Look ${state.spot.area}.` };
  }
  return { ...state, hintLevel: 2, feedback: `${nameOf(state.friend)} is hiding behind ${state.spot.label}. Tap there!` };
}

/** Leaves the round. Taps and hints after this are no-ops. */
export function exitHideAndSeek(state: HideAndSeekState): HideAndSeekState {
  if (state.phase === "exited") return state;
  return { ...state, phase: "exited", feedback: "Back to camp we go. Come and play again soon!" };
}

/**
 * A fresh round with the caller's new setting, friend and spot. The
 * accessibility choices and the last layout carry over; the progress does not.
 */
export function replayHideAndSeek(
  state: HideAndSeekState,
  next: { setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot },
): StartHideAndSeekResult {
  return startHideAndSeek({
    ...next,
    reducedMotion: state.reducedMotion,
    soundOff: state.soundOff,
    viewport: state.viewport,
  });
}

/** A new viewport (a resize or a rotation): the spot, the misses and the hints all stay. */
export function resizeHideAndSeek(state: HideAndSeekState, viewport: Viewport): HideAndSeekState {
  if (!(viewport.width > 0 && viewport.height > 0)) return state;
  const current = state.viewport;
  if (current && current.width === viewport.width && current.height === viewport.height) return state;
  return { ...state, viewport: { width: viewport.width, height: viewport.height } };
}

/** The narrowed area for hint 1: the third of the painting (by thirds each way) that holds the spot. */
function hintAreaFor(spot: HidingSpot): HintArea {
  const col = Math.min(2, Math.floor(spot.x * 3));
  const row = Math.min(2, Math.floor(spot.y * 3));
  return { left: col / 3, top: row / 3, width: 1 / 3, height: 1 / 3, area: spot.area };
}

/**
 * What the screen may show. Before hint 2 (and before a find) there is no spot
 * id or label here: only the setting, the friend, the feedback and, from hint 1,
 * the narrowed area.
 */
export function seekerView(state: HideAndSeekState): SeekerView {
  const revealed = state.phase === "found" || state.hintLevel >= 2;
  return {
    phase: state.phase,
    setting: copyOf(state.setting),
    friend: copyOf(state.friend),
    misses: state.misses,
    hintLevel: state.hintLevel,
    feedback: state.feedback,
    hintArea: state.phase === "searching" && state.hintLevel >= 1 ? hintAreaFor(state.spot) : null,
    revealedSpot: revealed ? { id: state.spot.id, label: state.spot.label, x: state.spot.x, y: state.spot.y } : null,
    canReplay: state.phase === "found",
  };
}

/** The authored painting for a visited setting (hiding-spots.ts), or null when it has none. */
export function paintingFor(settingId: string): string | null {
  return HIDING_SETTINGS.find((s) => s.settingId === settingId)?.art ?? null;
}

// ---------------------------------------------------------------------------
// Geometry: where the painting, the figure, the tap target and the hint area
// sit in the viewport. Everything here is in viewport pixels.
// ---------------------------------------------------------------------------

/** The painting's own proportions, used until its real picture has loaded. */
export const PAINTING_ASPECT = 16 / 9;

export interface Box { left: number; top: number; width: number; height: number }

/** The whole painting fitted and centred in the viewport (letterboxed): the box it is drawn in, in viewport pixels. */
export function paintingFrame(viewport: Viewport, aspect: number = PAINTING_ASPECT): Box {
  const width0 = Math.max(1, viewport.width);
  const height0 = Math.max(1, viewport.height);
  const ratio = aspect > 0 ? aspect : PAINTING_ASPECT;
  const fitsWidth = width0 / height0 <= ratio;
  const frameW = fitsWidth ? width0 : height0 * ratio;
  const frameH = fitsWidth ? width0 / ratio : height0;
  return { left: (width0 - frameW) / 2, top: (height0 - frameH) / 2, width: frameW, height: frameH };
}

/** Painting coordinates (0..1) to viewport pixels. */
export function paintingToViewport(point: Point, viewport: Viewport, aspect?: number): Point {
  const frame = paintingFrame(viewport, aspect);
  return { x: frame.left + point.x * frame.width, y: frame.top + point.y * frame.height };
}

/** Viewport pixels (a tap on the painting's own box) to painting coordinates (0..1). */
export function viewportToPainting(point: Point, viewport: Viewport, aspect?: number): Point {
  const frame = paintingFrame(viewport, aspect);
  return { x: (point.x - frame.left) / frame.width, y: (point.y - frame.top) / frame.height };
}

/**
 * Where the peeking figure and the tap target go for a spot. The figure is
 * centred on the spot, with its hidden share (`occlusion`) clipped off the top.
 * The ring is the tap target, drawn to the same radius `isTapOnSpot` uses.
 */
export function spotLayout(
  spot: HidingSpot,
  viewport: Viewport,
  aspect?: number,
): { center: Point; figure: Box & { hiddenShare: number }; ring: Box } {
  const frame = paintingFrame(viewport, aspect);
  const center = paintingToViewport(spot, viewport, aspect);
  const figureW = frame.width * 0.14;
  const figureH = frame.height * 0.26;
  const radius = Math.max(spot.tapRadius, 0.08);
  return {
    center,
    figure: { left: center.x - figureW / 2, top: center.y - figureH / 2, width: figureW, height: figureH, hiddenShare: spot.occlusion },
    ring: {
      left: center.x - radius * frame.width,
      top: center.y - radius * frame.height,
      width: 2 * radius * frame.width,
      height: 2 * radius * frame.height,
    },
  };
}

/** A painting-relative box (a hint area) in viewport pixels. */
export function boxToViewport(box: Box, viewport: Viewport, aspect?: number): Box {
  const frame = paintingFrame(viewport, aspect);
  return {
    left: frame.left + box.left * frame.width,
    top: frame.top + box.top * frame.height,
    width: box.width * frame.width,
    height: box.height * frame.height,
  };
}
