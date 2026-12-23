/**
 * Hide and Seek hiding spots (#805, epic #801, depends on #802).
 *
 * Authored hiding spots in painted settings a child can have visited, and the
 * pure helpers a Hide and Seek camp game needs to place a buddy behind them,
 * check a tap, and pick the next spot.
 *
 * Everything here is pure: no fetch, no writes, and the catalog passed to
 * `selectHidingSpot` is read, never mutated (epic #801: play never edits the
 * real camp). Coordinates are fractions of the painting (0–1 on each axis), so
 * a spot sits at the same place on the painting whatever size the screen draws
 * it, and `spotPlacement` turns them into viewport-relative boxes for portrait
 * and landscape cover crops alike.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

/** A hiding spot's area: the shape of cover the buddy hides behind. */
export type HidingSpotArea = "bush" | "rock" | "tree" | "crate" | "curtain" | "barrel" | "log" | "tent";

/** One authored hiding spot, relative to its setting's painting. */
export interface HidingSpot {
  /** Stable id, unique across every setting. */
  id: string;
  /** Human-readable name, shown when the buddy is found. */
  label: string;
  /** Horizontal position on the painting, 0 (left) to 1 (right). */
  x: number;
  /** Vertical position on the painting, 0 (top) to 1 (bottom). */
  y: number;
  /**
   * How much of the buddy the cover hides, 0.25 (a sliver peeks out) to 0.9
   * (almost all hidden, a recognizable part still shows). Never 0 (no game)
   * and never 1 (nothing to find).
   */
  occlusion: number;
  /** Tap radius as a fraction of the painting's smaller side; at least 0.08. */
  tapRadius: number;
  /** The kind of cover, which decides the shape the buddy is drawn behind. */
  area: HidingSpotArea;
}

/** A painted setting with its authored hiding spots. */
export interface HidingSetting {
  /** Field-guide place id (`location.bramblewood`), what the catalog names. */
  settingId: string;
  /** Site-absolute painting the spots are placed on. */
  art: string;
  /** At least three plausible hiding spots. */
  spots: HidingSpot[];
}

/**
 * The authored catalog: real field-guide places with painted art, each with at
 * least three hiding spots a buddy could plausibly squeeze behind. Coordinates
 * and occlusion are relative to the painting, so they hold at any draw size.
 */
export const HIDING_SETTINGS: readonly HidingSetting[] = [
  {
    settingId: "location.bramblewood",
    art: "/assets/biomes/bramblewood/portrait.webp",
    spots: [
      { id: "bramblewood-bush", label: "the bramble bush", x: 0.22, y: 0.68, occlusion: 0.55, tapRadius: 0.12, area: "bush" },
      { id: "bramblewood-hollow-tree", label: "the hollow tree", x: 0.71, y: 0.52, occlusion: 0.7, tapRadius: 0.11, area: "tree" },
      { id: "bramblewood-rock", label: "the mossy rock", x: 0.45, y: 0.8, occlusion: 0.4, tapRadius: 0.1, area: "rock" },
      { id: "bramblewood-log", label: "the fallen log", x: 0.6, y: 0.85, occlusion: 0.5, tapRadius: 0.12, area: "log" },
    ],
  },
  {
    settingId: "location.hollow_gate",
    art: "/assets/scenes/gemfall/hollow-gate.webp",
    spots: [
      { id: "hollow-gate-crate", label: "the supply crate", x: 0.18, y: 0.75, occlusion: 0.6, tapRadius: 0.11, area: "crate" },
      { id: "hollow-gate-barrel", label: "the rain barrel", x: 0.82, y: 0.7, occlusion: 0.65, tapRadius: 0.1, area: "barrel" },
      { id: "hollow-gate-curtain", label: "the gate curtain", x: 0.5, y: 0.45, occlusion: 0.75, tapRadius: 0.12, area: "curtain" },
      { id: "hollow-gate-tent", label: "the guard tent", x: 0.32, y: 0.62, occlusion: 0.45, tapRadius: 0.13, area: "tent" },
    ],
  },
];

/* ------------------------------------------------------------------------- */
/* Validation                                                                */
/* ------------------------------------------------------------------------- */

/** Why a hiding-spots catalog failed validation. */
export type HidingSpotErrorCode =
  | "too-few-settings"
  | "too-few-spots"
  | "bad-coordinate"
  | "tap-too-small"
  | "occlusion-out-of-range"
  | "duplicate-spot"
  | "missing-setting"
  | "missing-art"
  | "missing-label";

export interface HidingSpotError {
  code: HidingSpotErrorCode;
  spotId?: string;
  settingId?: string;
}

export interface HidingSpotValidation {
  ok: boolean;
  errors: HidingSpotError[];
}

/** The smallest tap radius a spot may declare, as a fraction of the painting. */
export const MIN_TAP_RADIUS = 0.08;

/** The narrowest and widest occlusion: a recognizable part always peeks out. */
export const MIN_OCCLUSION = 0.25;
export const MAX_OCCLUSION = 0.9;

/** The fewest settings and spots per setting the game needs to deal from. */
export const MIN_SETTINGS = 2;
export const MIN_SPOTS_PER_SETTING = 3;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * Validate an authored hiding-spots catalog. `settings` defaults to the
 * authored `HIDING_SETTINGS`; `knownSettingIds` is the set of field-guide
 * place ids that exist (when given, a setting id outside it is
 * `missing-setting`). Every error names its spot and setting where it can.
 */
export function validateHidingSpots(
  settings?: readonly HidingSetting[] | null,
  knownSettingIds?: ReadonlySet<string> | readonly string[],
): HidingSpotValidation {
  const errors: HidingSpotError[] = [];
  const list = settings == null ? HIDING_SETTINGS : Array.isArray(settings) ? settings : [];
  const known =
    knownSettingIds === undefined
      ? null
      : knownSettingIds instanceof Set
        ? knownSettingIds
        : new Set(knownSettingIds);

  if (list.length < MIN_SETTINGS) {
    errors.push({ code: "too-few-settings" });
  }

  const seenSpotIds = new Set<string>();
  const seenSettingIds = new Set<string>();

  for (const setting of list) {
    if (!setting || typeof setting !== "object") {
      errors.push({ code: "missing-setting" });
      continue;
    }
    const settingId = typeof setting.settingId === "string" && setting.settingId.length > 0 ? setting.settingId : null;
    if (settingId === null) {
      errors.push({ code: "missing-setting" });
    } else if (seenSettingIds.has(settingId)) {
      errors.push({ code: "duplicate-spot", settingId });
    } else {
      seenSettingIds.add(settingId);
    }
    if (settingId !== null && known !== null && !known.has(settingId)) {
      errors.push({ code: "missing-setting", settingId });
    }
    if (typeof setting.art !== "string" || setting.art.length === 0) {
      errors.push({ code: "missing-art", ...(settingId ? { settingId } : {}) });
    }

    const spots = Array.isArray(setting.spots) ? setting.spots : [];
    if (spots.length < MIN_SPOTS_PER_SETTING) {
      errors.push({ code: "too-few-spots", ...(settingId ? { settingId } : {}) });
    }

    for (const spot of spots) {
      if (!spot || typeof spot !== "object") {
        errors.push({ code: "missing-label", ...(settingId ? { settingId } : {}) });
        continue;
      }
      const spotId = typeof spot.id === "string" && spot.id.length > 0 ? spot.id : null;
      const ref = { ...(spotId ? { spotId } : {}), ...(settingId ? { settingId } : {}) };

      if (spotId === null) {
        errors.push({ code: "duplicate-spot", ...ref });
      } else if (seenSpotIds.has(spotId)) {
        errors.push({ code: "duplicate-spot", ...ref });
      } else {
        seenSpotIds.add(spotId);
      }

      if (typeof spot.label !== "string" || spot.label.length === 0) {
        errors.push({ code: "missing-label", ...ref });
      }

      if (!isFiniteNumber(spot.x) || spot.x < 0 || spot.x > 1 || !isFiniteNumber(spot.y) || spot.y < 0 || spot.y > 1) {
        errors.push({ code: "bad-coordinate", ...ref });
      }

      if (!isFiniteNumber(spot.tapRadius) || spot.tapRadius < MIN_TAP_RADIUS) {
        errors.push({ code: "tap-too-small", ...ref });
      }

      if (!isFiniteNumber(spot.occlusion) || spot.occlusion < MIN_OCCLUSION || spot.occlusion > MAX_OCCLUSION) {
        errors.push({ code: "occlusion-out-of-range", ...ref });
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/* ------------------------------------------------------------------------- */
/* Selection                                                                 */
/* ------------------------------------------------------------------------- */

export interface SelectHidingSpotOptions {
  /** Injected random source, 0 (inclusive) to 1 (exclusive); defaults to Math.random. */
  random?: () => number;
  /** The spot used last time; avoided when the setting has alternatives. */
  previousSpotId?: string;
  /** A friend id to use, honoured only when that friend is in the crew. */
  friendId?: string;
  /** The authored settings to pick from; defaults to HIDING_SETTINGS. */
  settings?: readonly HidingSetting[];
}

export type SelectHidingSpotResult =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

/**
 * Pick the next hiding spot for a game of Hide and Seek.
 *
 * Only settings the catalog proves the household has visited (intersected with
 * the authored settings) are dealt from, and the friend comes from the selected
 * crew, preferring the hero's buddy. An explicit `friendId` is honoured only
 * when that friend is in the crew. The previous spot is avoided when the
 * setting has alternatives. Deterministic under an injected `random`: the same
 * catalog and seed always deal the same spot.
 */
export function selectHidingSpot(
  catalog: CampGameCatalog,
  options: SelectHidingSpotOptions = {},
): SelectHidingSpotResult {
  const authored = options.settings ?? HIDING_SETTINGS;
  const random = options.random ?? Math.random;

  // Visited settings the catalog holds, intersected with the authored ones.
  const visitedIds = new Set(catalog.settings.map((entry) => entry.id));
  const available = authored.filter((setting) => visitedIds.has(setting.settingId));
  if (available.length === 0) {
    return { ok: false, reason: "no-visited-setting" };
  }

  // The friend: an explicit id honoured only in the crew, else the buddy,
  // else the crew's first friend.
  const friends = catalog.friends;
  if (friends.length === 0) {
    return { ok: false, reason: "no-friend" };
  }
  let friend: CampGameEntry | null = null;
  if (options.friendId !== undefined) {
    friend = friends.find((f) => f.id === options.friendId) ?? null;
    if (friend === null) {
      return { ok: false, reason: "no-friend" };
    }
  } else {
    friend = catalog.buddy ?? friends[0] ?? null;
    if (friend === null) {
      return { ok: false, reason: "no-friend" };
    }
  }

  // Pick a setting, then a spot within it, avoiding the previous spot when
  // the setting has alternatives.
  const setting = available[Math.floor(random() * available.length) % available.length]!;
  const spots = setting.spots;
  const alternatives = spots.filter((spot) => spot.id !== options.previousSpotId);
  const pool = alternatives.length > 0 ? alternatives : spots;
  const spot = pool[Math.floor(random() * pool.length) % pool.length]!;

  return { ok: true, setting, friend, spot };
}

/* ------------------------------------------------------------------------- */
/* Tap detection and placement                                               */
/* ------------------------------------------------------------------------- */

/**
 * Whether a tap at painting-relative `{x, y}` lands on the spot. The radius
 * is generous (`tapRadius`, at least 0.08 of the painting's smaller side), so
 * a child's finger near the cover still counts.
 */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }): boolean {
  const dx = point.x - spot.x;
  const dy = point.y - spot.y;
  return dx * dx + dy * dy <= spot.tapRadius * spot.tapRadius;
}

/** A viewport's size, in any unit (pixels, fractions); only the ratio matters. */
export interface SpotViewport {
  width: number;
  height: number;
}

/** A box relative to the viewport, in the same unit as the viewport. */
export interface SpotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement {
  /** The buddy's visible box (the part that peeks out), viewport-relative. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The generous tap box, viewport-relative; always at least 0.16 of the frame. */
  tap: SpotBox;
  /** Whether any of the buddy is inside the frame after the cover crop. */
  visible: boolean;
}

/**
 * The smallest tap box, as a fraction of the viewport's smaller side.
 * Generous for a child's finger on a phone.
 */
export const MIN_TAP_BOX = 0.16;

/** The buddy's drawn height as a fraction of the painting's smaller side. */
const FIGURE_HEIGHT = 0.28;

/** The least of the buddy that must show above the cover, as a share of its height. */
const MIN_PEEK = 1 - MAX_OCCLUSION;

/**
 * Where the buddy and its tap box land on screen for a spot, given the
 * viewport the painting is drawn in.
 *
 * The painting is cover-cropped into the viewport (it fills the frame,
 * overflowing on the long axis), so a spot near an edge can fall outside a
 * portrait or landscape crop; `visible` says whether any of the buddy still
 * shows, and the boxes are clamped into the frame so a tap always lands
 * somewhere reachable. `figure` is the buddy's figure id (used for its
 * aspect, so a tall thin friend and a wide one peek out differently);
 * `paintingAspect` is the painting's width over height (default 16:9).
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: SpotViewport,
  figure?: { aspect?: number },
  paintingAspect: number = 16 / 9,
): SpotPlacement {
  const vw = viewport.width;
  const vh = viewport.height;
  const minSide = Math.min(vw, vh);
  const viewAspect = vw / vh;

  // Cover crop: the painting fills the viewport, overflowing on the long axis.
  // scale is viewport units per painting fraction on the short axis.
  const scale = viewAspect > paintingAspect ? vw : vh * paintingAspect;
  const drawnW = scale;
  const drawnH = scale / paintingAspect;
  const offsetX = (vw - drawnW) / 2;
  const offsetY = (vh - drawnH) / 2;

  // The spot's centre on screen.
  const cx = offsetX + spot.x * drawnW;
  const cy = offsetY + spot.y * drawnH;

  // The buddy's visible box: its height on screen, and the share that peeks
  // out above the cover (1 - occlusion). A wider figure (aspect > 1) shows
  // wider; a taller one (aspect < 1) shows narrower.
  const figureAspect = figure?.aspect ?? 0.7;
  const buddyH = FIGURE_HEIGHT * minSide;
  const peekShare = Math.min(1, Math.max(MIN_PEEK, 1 - spot.occlusion));
  const visibleH = buddyH * peekShare;
  const visibleW = visibleH * figureAspect;

  // The buddy peeks out just above the spot's centre (it hides behind cover).
  let left = cx - visibleW / 2;
  let top = cy - visibleH;
  let width = visibleW;
  let height = visibleH;

  // Clamp into the frame so the peeking part is always reachable.
  left = Math.max(0, Math.min(left, vw));
  top = Math.max(0, Math.min(top, vh));
  width = Math.max(0, Math.min(width, vw - left));
  height = Math.max(0, Math.min(height, vh - top));

  // The tap box: a generous square around the spot, at least MIN_TAP_BOX of
  // the frame's smaller side, clamped into the frame.
  const tapSize = Math.max(spot.tapRadius * 2 * minSide, MIN_TAP_BOX * minSide);
  let tapLeft = cx - tapSize / 2;
  let tapTop = cy - tapSize / 2;
  if (tapLeft < 0) tapLeft = 0;
  if (tapTop < 0) tapTop = 0;
  if (tapLeft + tapSize > vw) tapLeft = Math.max(0, vw - tapSize);
  if (tapTop + tapSize > vh) tapTop = Math.max(0, vh - tapSize);

  const visible = width > 0 && height > 0;

  return {
    left,
    top,
    width,
    height,
    tap: { left: tapLeft, top: tapTop, width: tapSize, height: tapSize },
    visible,
  };
}
