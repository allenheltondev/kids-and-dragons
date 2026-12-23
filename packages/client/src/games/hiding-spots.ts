/**
 * Hide and Seek hiding spots (#805, Camp Games epic #801, on the #802
 * catalog).
 *
 * A camp game of hide and seek: the crew's buddy hides in a painted setting
 * the household has visited, and a recognizable part of the buddy peeks out
 * from behind the cover painted at the spot. This module authors the spots,
 * validates them, chooses one for a play, and places the buddy and its tap
 * target on screen. Pure and fetch-free like camp-game-catalog.ts: nothing
 * here reads the network, writes state, or mutates its inputs.
 *
 * Coordinates. Every spot is recorded relative to its setting's painting:
 * `x` is a fraction of the painting's width, `y` a fraction of its height,
 * and lengths (`tapRadius`, `area`, a figure's width and height) are
 * fractions of the same unit square, so distances are measured in fraction
 * space and `isTapOnSpot` needs no painting aspect. On screen the
 * painting's aspect stretches the unit square; `spotPlacement` maps
 * everything through the centered cover crop, the way the stage draws a
 * backdrop (docs/art-pipeline.md: backdrops are 1920 x 1080).
 *
 * Occlusion. `occlusion` is the fraction of the buddy hidden behind the
 * cover painted at the spot, between 0.25 and 0.9: at least a tenth of the
 * buddy always peeks out, so the hider stays recognizable. The spot point
 * (x, y) is the peek line: the top (1 - occlusion) of the figure shows
 * above it, the bottom `occlusion` hides behind the cover in front.
 *
 * Tap area. `tapRadius` is deliberately generous (validated at 0.08 or
 * more of the painting, authored around 0.10 to 0.12, never smaller than
 * the hiding place's own half-extent), and `spotPlacement` floors the
 * on-screen tap box at 0.16 of the viewport in each dimension, so a small
 * finger on a cropped phone still reaches.
 *
 * Spoiler rule, as in #802: a setting is playable only when the saved
 * adventure book proves the household visited it (`selectHidingSpot`
 * intersects the catalog's visited settings with the authored ones). The
 * authored ids and art here are real Field Guide place ids and pictures
 * (content/field-guide.json), checked by the tests against that file.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

/** A hiding spot, recorded relative to its setting's painting. */
export interface HidingSpot {
  /** Globally unique id, so a previous spot is unambiguous across settings. */
  id: string;
  /** What the cover is called, in a child's words ("Hollow log"). */
  label: string;
  /** Fraction of the painting's width, 0 to 1. */
  x: number;
  /** Fraction of the painting's height, 0 to 1. */
  y: number;
  /** Fraction of the buddy hidden behind the cover, 0.25 to 0.9. */
  occlusion: number;
  /** Generous tap radius in painting fractions, at least 0.08. */
  tapRadius: number;
  /** Side of the square hiding place, in painting fractions, centered on (x, y). */
  area: number;
}

/** A painted setting with its authored hiding spots. */
export interface HidingSetting {
  /** Field Guide place id (content/field-guide.json, category "places"). */
  settingId: string;
  /** Site-absolute picture of the setting, as the Field Guide records it. */
  art: string;
  spots: HidingSpot[];
}

/** At least this many painted settings, each with at least this many spots. */
export const MIN_HIDING_SETTINGS = 2;
export const MIN_SPOTS_PER_SETTING = 3;
/** The smallest generous tap radius, in painting fractions. */
export const MIN_TAP_RADIUS = 0.08;
/** The fraction of the buddy hidden behind the cover stays within this range. */
export const OCCLUSION_MIN = 0.25;
export const OCCLUSION_MAX = 0.9;
/** The on-screen tap box is never smaller than this fraction of the viewport. */
export const MIN_TAP_BOX = 0.16;
/** Backdrops and scene paintings are 1920 x 1080 (docs/art-pipeline.md). */
export const DEFAULT_PAINTING_ASPECT = 16 / 9;
/** A standing buddy, in painting fractions, when no figure shape is given. */
export const DEFAULT_FIGURE = { width: 0.12, height: 0.26 };

/**
 * The authored hiding spots (#805): three painted settings a child can
 * have visited, three plausible spots each, using the settings' existing
 * art. Coordinates stay toward the middle of each painting so the centered
 * cover crop keeps every spot in frame on a portrait phone and a landscape
 * TV alike; a game may still report a spot cropped away (`visible`) on an
 * extreme viewport.
 */
export const HIDING_SETTINGS: HidingSetting[] = [
  {
    settingId: "location.bramblewood",
    art: "/assets/biomes/bramblewood/portrait.webp",
    spots: [
      { id: "hollow-log", label: "Hollow log", x: 0.4, y: 0.62, occlusion: 0.55, tapRadius: 0.11, area: 0.18 },
      { id: "bramble-thicket", label: "Bramble thicket", x: 0.5, y: 0.44, occlusion: 0.7, tapRadius: 0.12, area: 0.2 },
      { id: "mossy-boulder", label: "Mossy boulder", x: 0.6, y: 0.58, occlusion: 0.4, tapRadius: 0.1, area: 0.16 },
    ],
  },
  {
    settingId: "location.hollow_gate",
    art: "/assets/scenes/gemfall/hollow-gate.webp",
    spots: [
      { id: "gate-pillar", label: "Gate pillar", x: 0.42, y: 0.5, occlusion: 0.6, tapRadius: 0.11, area: 0.18 },
      { id: "gate-hollow", label: "The gate's hollow", x: 0.5, y: 0.6, occlusion: 0.75, tapRadius: 0.12, area: 0.2 },
      { id: "waystone", label: "Waystone", x: 0.58, y: 0.42, occlusion: 0.35, tapRadius: 0.1, area: 0.14 },
    ],
  },
  {
    settingId: "location.stone_crossing",
    art: "/assets/biomes/stone_crossing/portrait.webp",
    spots: [
      { id: "standing-stone", label: "Standing stone", x: 0.44, y: 0.52, occlusion: 0.5, tapRadius: 0.11, area: 0.18 },
      { id: "trail-cairn", label: "Trail cairn", x: 0.52, y: 0.64, occlusion: 0.65, tapRadius: 0.12, area: 0.2 },
      { id: "low-wall", label: "Low wall", x: 0.6, y: 0.46, occlusion: 0.45, tapRadius: 0.1, area: 0.16 },
    ],
  },
];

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

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const unit = (n: unknown): n is number => finite(n) && n >= 0 && n <= 1;
const blank = (s: unknown): boolean => typeof s !== "string" || s.trim() === "";

/**
 * Validate an authored spot catalog. `settings` defaults to
 * `HIDING_SETTINGS`; `knownSettingIds` (the place ids the downloaded Field
 * Guide knows) makes `missing-setting` fire for an id the content no
 * longer has. Bad geometry (a coordinate outside 0 to 1, a non-positive
 * area) reports `bad-coordinate`; a spot with no usable id or label
 * reports `missing-label`. Spot ids must be unique across the whole
 * catalog, so a previous spot id names one spot.
 */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string>,
): HidingSpotValidation {
  const errors: HidingSpotError[] = [];
  const list = Array.isArray(settings) ? settings : [];
  const known = knownSettingIds === undefined ? null : new Set(knownSettingIds);
  if (list.length < MIN_HIDING_SETTINGS) errors.push({ code: "too-few-settings" });

  const seenSpotIds = new Set<string>();
  for (const setting of list) {
    const settingId = typeof setting?.settingId === "string" ? setting.settingId : "";
    if (blank(settingId) || (known !== null && !known.has(settingId))) {
      errors.push({ code: "missing-setting", settingId: settingId || undefined });
    }
    if (blank(setting?.art)) errors.push({ code: "missing-art", settingId: settingId || undefined });
    const spots = Array.isArray(setting?.spots) ? setting.spots : [];
    if (spots.length < MIN_SPOTS_PER_SETTING) {
      errors.push({ code: "too-few-spots", settingId: settingId || undefined });
    }
    for (const spot of spots) {
      const spotId = typeof spot?.id === "string" ? spot.id : "";
      const at = { spotId: spotId || undefined, settingId: settingId || undefined };
      if (blank(spotId) || blank(spot?.label)) errors.push({ code: "missing-label", ...at });
      if (spotId && seenSpotIds.has(spotId)) errors.push({ code: "duplicate-spot", ...at });
      if (spotId) seenSpotIds.add(spotId);
      if (!unit(spot?.x) || !unit(spot?.y) || !finite(spot?.area) || spot.area <= 0 || spot.area > 1) {
        errors.push({ code: "bad-coordinate", ...at });
      }
      if (!finite(spot?.tapRadius) || spot.tapRadius < MIN_TAP_RADIUS) {
        errors.push({ code: "tap-too-small", ...at });
      }
      if (!finite(spot?.occlusion) || spot.occlusion < OCCLUSION_MIN || spot.occlusion > OCCLUSION_MAX) {
        errors.push({ code: "occlusion-out-of-range", ...at });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface SelectHidingSpotOptions {
  /** Injected randomness, [0, 1); defaults to Math.random. */
  random?: () => number;
  /** The spot the last round used; avoided when an alternative exists. */
  previousSpotId?: string;
  /** A friend to hide; honoured only when the selected crew has them. */
  friendId?: string;
  /** The authored catalog to choose from; defaults to HIDING_SETTINGS. */
  settings?: readonly HidingSetting[];
}

export type SelectHidingSpotResult =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

/**
 * Choose a setting, a friend and a spot for one round of hide and seek.
 *
 * Only settings the saved book proves visited (the #802 catalog's
 * settings) and that the authored catalog holds are eligible; a setting
 * with no spots is not available. The friend comes from the selected
 * crew's friends: an explicit `friendId` is honoured only when the crew
 * has that friend, otherwise the chosen buddy hides, otherwise the crew's
 * first friend. The previous spot is avoided whenever any alternative
 * exists. The pick is a single draw over all eligible (setting, spot)
 * pairs, so the same injected random always deals the same round, and
 * nothing is mutated.
 */
export function selectHidingSpot(
  catalog: CampGameCatalog,
  options: SelectHidingSpotOptions = {},
): SelectHidingSpotResult {
  const authored = Array.isArray(options.settings) ? options.settings : HIDING_SETTINGS;
  const visited = new Set((catalog.settings ?? []).map((s) => s.id));
  const eligible = authored.filter(
    (s) => visited.has(s.settingId) && Array.isArray(s.spots) && s.spots.length > 0,
  );
  if (eligible.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = catalog.friends ?? [];
  if (friends.length === 0) return { ok: false, reason: "no-friend" };

  const explicit =
    options.friendId === undefined ? undefined : friends.find((f) => f.id === options.friendId);
  const friend = explicit ?? catalog.buddy ?? friends.find((f) => f.isBuddy) ?? friends[0]!;

  let candidates: { setting: HidingSetting; spot: HidingSpot }[] = [];
  for (const setting of eligible) {
    for (const spot of setting.spots) candidates.push({ setting, spot });
  }
  if (options.previousSpotId !== undefined && candidates.length > 1) {
    const without = candidates.filter((c) => c.spot.id !== options.previousSpotId);
    if (without.length > 0) candidates = without;
  }

  const roll = (options.random ?? Math.random)();
  const t = finite(roll) ? Math.min(Math.max(roll, 0), 1 - Number.EPSILON) : 0;
  const picked = candidates[Math.min(Math.floor(t * candidates.length), candidates.length - 1)]!;
  return { ok: true, setting: picked.setting, friend, spot: picked.spot };
}

/**
 * Whether a tap at painting fractions (x, y) lands on the spot: within
 * the spot's generous tap radius of its center. A tap that is not a
 * finite point is never on the spot.
 */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }): boolean {
  const dx = point.x - spot.x;
  const dy = point.y - spot.y;
  return Math.hypot(dx, dy) <= spot.tapRadius;
}

/** A viewport in any consistent units (pixels). */
export interface HidingViewport {
  width: number;
  height: number;
}

/** A buddy's drawn shape, in painting fractions. */
export interface HidingFigure {
  width: number;
  height: number;
}

/** A box in viewport fractions: left and top from the viewport's corner. */
export interface SpotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement extends SpotBox {
  /** The generous tap target, in viewport fractions. */
  tap: SpotBox;
  /** Whether the spot itself lies inside the visible crop. */
  visible: boolean;
}

const clamp01 = (n: number): number => Math.min(Math.max(n, 0), 1);

/** Shift a box into the frame, capping its size at the whole viewport. */
function clampBox(box: SpotBox): SpotBox {
  const width = Math.min(Math.max(box.width, 0), 1);
  const height = Math.min(Math.max(box.height, 0), 1);
  return {
    left: Math.min(Math.max(box.left, 0), 1 - width),
    top: Math.min(Math.max(box.top, 0), 1 - height),
    width,
    height,
  };
}

/**
 * Where the buddy and its tap target go on screen, in viewport fractions.
 *
 * The painting is drawn as a centered cover crop into the viewport (the
 * way the stage draws a backdrop), and the spot's painting fractions map
 * through it. The buddy figure stands centered on the spot's x, with the
 * top (1 - occlusion) of its height above the spot's y (the part peeking
 * out) and the bottom `occlusion` below it (hidden behind the cover
 * painted at the spot). Both the figure box and the tap box are clamped
 * into the frame, so the result is in-frame for portrait and landscape
 * crops and any figure shape; `visible` reports whether the spot itself
 * survived the crop (a caller hides a spot that is not visible rather
 * than drawing it pinned to an edge). The tap box is centered on the
 * spot, never smaller than MIN_TAP_BOX of the viewport in each dimension.
 *
 * Total and pure: degenerate viewports, aspects and figure shapes fall
 * back to defaults, and invalid spot geometry is clamped rather than
 * throwing (validation is the gate that reports it).
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: HidingViewport,
  figure: HidingFigure = DEFAULT_FIGURE,
  paintingAspect: number = DEFAULT_PAINTING_ASPECT,
): SpotPlacement {
  const vw = finite(viewport?.width) && viewport.width > 0 ? viewport.width : 1;
  const vh = finite(viewport?.height) && viewport.height > 0 ? viewport.height : 1;
  const pa = finite(paintingAspect) && paintingAspect > 0 ? paintingAspect : DEFAULT_PAINTING_ASPECT;

  // Centered cover crop: the painting scaled to cover the viewport.
  const va = vw / vh;
  const dw = va >= pa ? vw : vh * pa;
  const dh = va >= pa ? vw / pa : vh;
  const ox = (vw - dw) / 2;
  const oy = (vh - dh) / 2;
  const mapX = (fx: number): number => (ox + fx * dw) / vw;
  const mapY = (fy: number): number => (oy + fy * dh) / vh;
  const lenX = (l: number): number => (l * dw) / vw;
  const lenY = (l: number): number => (l * dh) / vh;

  const sx = finite(spot?.x) ? clamp01(spot.x) : 0.5;
  const sy = finite(spot?.y) ? clamp01(spot.y) : 0.5;
  const occlusion = finite(spot?.occlusion) ? clamp01(spot.occlusion) : 0.5;
  const tapRadius = finite(spot?.tapRadius) && spot.tapRadius > 0 ? spot.tapRadius : MIN_TAP_RADIUS;
  const fw = finite(figure?.width) && figure.width > 0 ? figure.width : DEFAULT_FIGURE.width;
  const fh = finite(figure?.height) && figure.height > 0 ? figure.height : DEFAULT_FIGURE.height;

  const box = clampBox({
    left: mapX(sx - fw / 2),
    top: mapY(sy - (1 - occlusion) * fh),
    width: lenX(fw),
    height: lenY(fh),
  });

  const cx = mapX(sx);
  const cy = mapY(sy);
  const tapW = Math.max(lenX(2 * tapRadius), MIN_TAP_BOX);
  const tapH = Math.max(lenY(2 * tapRadius), MIN_TAP_BOX);
  const tap = clampBox({ left: cx - tapW / 2, top: cy - tapH / 2, width: tapW, height: tapH });

  return { ...box, tap, visible: cx >= 0 && cx <= 1 && cy >= 0 && cy <= 1 };
}
