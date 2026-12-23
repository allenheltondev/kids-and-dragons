/**
 * Hide and Seek hiding spots (#805, epic #801): where a buddy hides in a
 * painted setting a child has visited, and the pure rules that pick one,
 * check a tap and place the figure on screen.
 *
 * The authored catalog (`HIDING_SETTINGS`) names real Field Guide places
 * (`content/field-guide.json`, category `places`) and their existing
 * paintings. Every coordinate is a fraction of the painting (0..1 across and
 * down), so a spot means the same thing on a phone and a television. A spot's
 * `occlusion` is how much of the buddy the cover hides (0.25..0.9): a
 * recognizable part always peeks out. Its `tapRadius` is the generous tap
 * target, as a fraction of the painting's width (at least 0.08).
 *
 * Selection reads only the spoiler-safe camp game catalog (#802): a setting
 * must be one the household has visited *and* one with authored spots, and
 * the friend comes from the selected crew, the hero's buddy preferred. The
 * previous spot is avoided when another exists. Everything is pure and
 * deterministic under an injected `random`; nothing here fetches, writes or
 * mutates its inputs.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

/** One authored hiding spot on a setting's painting. */
export interface HidingSpot {
  /** Stable id, unique across the whole catalog (a setting's spots included). */
  id: string;
  /** What a child calls it: "Behind the broad trunk". */
  label: string;
  /** Where the spot's middle sits on the painting, 0..1 across. */
  x: number;
  /** Where the spot's middle sits on the painting, 0..1 down. */
  y: number;
  /**
   * How much of the buddy this cover hides, 0.25..0.9: enough that the game
   * is a search, never so much that nothing recognizable peeks out.
   */
  occlusion: number;
  /**
   * The tap target's radius on the painting, as a fraction of its width; at
   * least 0.08, so a small finger still reaches it.
   */
  tapRadius: number;
  /** The kind of cover, in words: "a broad trunk", "the bridge arch". */
  area: string;
}

/** A painted setting with its authored hiding spots. */
export interface HidingSetting {
  /** A real Field Guide place id (`content/field-guide.json`, category `places`). */
  settingId: string;
  /** The painting, site-absolute, as the Field Guide entry declares it. */
  art: string;
  spots: HidingSpot[];
}

/**
 * The authored hiding spots (#805): real Field Guide places a child can have
 * visited, each with plausible cover its existing painting shows. Coordinates
 * and occlusion are relative to the painting.
 */
export const HIDING_SETTINGS: readonly HidingSetting[] = [
  {
    settingId: "biome.enchanted_woods",
    art: "/assets/biomes/enchanted_woods/portrait.webp",
    spots: [
      { id: "enchanted-woods-trunk", label: "Behind the broad trunk", x: 0.28, y: 0.62, occlusion: 0.7, tapRadius: 0.12, area: "a broad trunk" },
      { id: "enchanted-woods-ferns", label: "In the fern hollow", x: 0.62, y: 0.78, occlusion: 0.55, tapRadius: 0.12, area: "the fern hollow" },
      { id: "enchanted-woods-log", label: "Under the fallen log", x: 0.45, y: 0.85, occlusion: 0.8, tapRadius: 0.11, area: "the fallen log" },
      { id: "enchanted-woods-boughs", label: "Up in the low boughs", x: 0.78, y: 0.35, occlusion: 0.45, tapRadius: 0.1, area: "the low boughs" },
    ],
  },
  {
    settingId: "location.stone_crossing",
    art: "/assets/biomes/stone_crossing/portrait.webp",
    spots: [
      { id: "stone-crossing-arch", label: "Under the bridge arch", x: 0.5, y: 0.7, occlusion: 0.75, tapRadius: 0.13, area: "the bridge arch" },
      { id: "stone-crossing-milestone", label: "Behind the milestone", x: 0.22, y: 0.75, occlusion: 0.6, tapRadius: 0.11, area: "the milestone" },
      { id: "stone-crossing-booth", label: "In the toll keeper's shadow", x: 0.8, y: 0.66, occlusion: 0.65, tapRadius: 0.12, area: "the toll booth" },
      { id: "stone-crossing-stones", label: "Among the stepping stones", x: 0.38, y: 0.88, occlusion: 0.5, tapRadius: 0.12, area: "the stepping stones" },
    ],
  },
  {
    settingId: "biome.whispering_marsh",
    art: "/assets/biomes/whispering_marsh/portrait.webp",
    spots: [
      { id: "whispering-marsh-reeds", label: "Deep in the reeds", x: 0.3, y: 0.8, occlusion: 0.85, tapRadius: 0.12, area: "the tall reeds" },
      { id: "whispering-marsh-log", label: "Behind the sunken log", x: 0.58, y: 0.82, occlusion: 0.7, tapRadius: 0.12, area: "the sunken log" },
      { id: "whispering-marsh-willow", label: "Under the willow", x: 0.75, y: 0.6, occlusion: 0.55, tapRadius: 0.13, area: "the willow" },
      { id: "whispering-marsh-mist", label: "Where the mist pools", x: 0.45, y: 0.55, occlusion: 0.4, tapRadius: 0.14, area: "the pooling mist" },
    ],
  },
];

/* ---------------------------------------------------------------------------
 * Validation
 * ------------------------------------------------------------------------- */

/** What a hiding-spots catalog failed on. */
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

/** The fewest settings a catalog needs, and the fewest spots each needs. */
export const MIN_SETTINGS = 2;
export const MIN_SPOTS = 3;

/** The least tap radius a spot may declare, as a fraction of the painting's width. */
export const MIN_TAP_RADIUS = 0.08;

/** How much of the buddy a spot may hide: a recognizable part always peeks out. */
export const OCCLUSION_RANGE = { min: 0.25, max: 0.9 } as const;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * Everything wrong with a hiding-spots catalog. `settings` defaults to the
 * authored `HIDING_SETTINGS`; `knownSettingIds`, when given, is the set of
 * real Field Guide place ids a `settingId` must belong to (a `missing-setting`
 * error names one that does not). Pure: nothing is mutated.
 */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: readonly string[],
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const known = knownSettingIds ? new Set(knownSettingIds) : null;
  const seenSpotIds = new Set<string>();

  if (settings.length < MIN_SETTINGS) {
    errors.push({ code: "too-few-settings" });
  }

  for (const setting of settings) {
    const settingId = typeof setting?.settingId === "string" ? setting.settingId : "";
    if (!settingId) {
      errors.push({ code: "missing-setting" });
    } else if (known && !known.has(settingId)) {
      errors.push({ code: "missing-setting", settingId });
    }
    if (typeof setting?.art !== "string" || setting.art.length === 0) {
      errors.push({ code: "missing-art", ...(settingId ? { settingId } : {}) });
    }
    const spots = Array.isArray(setting?.spots) ? setting.spots : [];
    if (spots.length < MIN_SPOTS) {
      errors.push({ code: "too-few-spots", ...(settingId ? { settingId } : {}) });
    }
    for (const spot of spots) {
      const spotId = typeof spot?.id === "string" && spot.id.length > 0 ? spot.id : undefined;
      const at = { ...(settingId ? { settingId } : {}), ...(spotId ? { spotId } : {}) };
      if (!spotId) {
        errors.push({ code: "duplicate-spot", ...at });
      } else if (seenSpotIds.has(spotId)) {
        errors.push({ code: "duplicate-spot", ...at });
      } else {
        seenSpotIds.add(spotId);
      }
      if (typeof spot?.label !== "string" || spot.label.length === 0) {
        errors.push({ code: "missing-label", ...at });
      }
      if (!isFiniteNumber(spot?.x) || spot.x < 0 || spot.x > 1 || !isFiniteNumber(spot?.y) || spot.y < 0 || spot.y > 1) {
        errors.push({ code: "bad-coordinate", ...at });
      }
      if (!isFiniteNumber(spot?.tapRadius) || spot.tapRadius < MIN_TAP_RADIUS) {
        errors.push({ code: "tap-too-small", ...at });
      }
      if (
        !isFiniteNumber(spot?.occlusion) ||
        spot.occlusion < OCCLUSION_RANGE.min ||
        spot.occlusion > OCCLUSION_RANGE.max
      ) {
        errors.push({ code: "occlusion-out-of-range", ...at });
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/* ---------------------------------------------------------------------------
 * Selection
 * ------------------------------------------------------------------------- */

export interface SelectHidingSpotOptions {
  /** Injected randomness, 0..1; defaults to `Math.random`. Deterministic under it. */
  random?: () => number;
  /** The spot the last round used; avoided when another spot exists. */
  previousSpotId?: string;
  /** A friend id to hide; honoured only when the selected crew has that friend. */
  friendId?: string;
  /** The authored settings to choose from; defaults to `HIDING_SETTINGS`. */
  settings?: readonly HidingSetting[];
}

export type SelectHidingSpotResult =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

/** Pick `list[floor(random() * list.length)]`, clamped; a bad random reads as 0. */
function pick<T>(list: readonly T[], random: () => number): T {
  const r = random();
  const index = Math.min(list.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * list.length)));
  return list[index] as T;
}

/**
 * Choose where the buddy hides this round (#805): a setting the household has
 * visited that also has authored spots, a friend of the selected crew (an
 * explicit `friendId` honoured only when the crew has that friend, else the
 * hero's buddy, else the first friend), and a spot that is not the previous
 * round's when another exists. Returns `no-visited-setting` when no visited
 * setting has spots, `no-friend` when the crew has no friends. Pure: the
 * catalog and the settings are read, never mutated.
 */
export function selectHidingSpot(
  catalog: CampGameCatalog,
  options: SelectHidingSpotOptions = {},
): SelectHidingSpotResult {
  const random = options.random ?? Math.random;
  const authored = options.settings ?? HIDING_SETTINGS;

  // Only settings the household has visited (the catalog's) that also have
  // authored spots. An id the snapshot does not prove visited never appears.
  const visitedIds = new Set((catalog.settings ?? []).map((entry) => entry.id));
  const available = authored.filter(
    (setting) => visitedIds.has(setting.settingId) && Array.isArray(setting.spots) && setting.spots.length > 0,
  );
  if (available.length === 0) {
    return { ok: false, reason: "no-visited-setting" };
  }

  // The friend: an explicit id only when the crew actually has that friend,
  // else the hero's buddy in this crew, else the first friend.
  const friends = catalog.friends ?? [];
  const explicit = options.friendId !== undefined ? friends.find((f) => f.id === options.friendId) : undefined;
  const friend = explicit ?? catalog.buddy ?? friends[0] ?? null;
  if (!friend) {
    return { ok: false, reason: "no-friend" };
  }

  const setting = pick(available, random);
  const spots = setting.spots;
  // Avoid an immediate repeat when the setting has another spot to give.
  const alternatives =
    options.previousSpotId !== undefined && spots.length > 1
      ? spots.filter((spot) => spot.id !== options.previousSpotId)
      : spots;
  const pool = alternatives.length > 0 ? alternatives : spots;
  const spot = pick(pool, random);

  return { ok: true, setting, friend, spot };
}

/* ---------------------------------------------------------------------------
 * Taps and placement
 * ------------------------------------------------------------------------- */

/**
 * Whether a tap at painting-relative `(x, y)` lands on this spot: within its
 * `tapRadius` of its middle, so the target stays generous for a small finger.
 */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }): boolean {
  const dx = point.x - spot.x;
  const dy = point.y - spot.y;
  return dx * dx + dy * dy <= spot.tapRadius * spot.tapRadius;
}

/** The viewport a painting is drawn into, in pixels. */
export interface SpotViewport {
  width: number;
  height: number;
}

/** The buddy figure peeking out of a spot, as shapes vary. */
export interface SpotFigure {
  /** The figure's painted width over its height; defaults to a standing person's. */
  aspect?: number;
  /** The figure's height as a fraction of the painting's height. */
  height?: number;
}

/** Where a spot's figure and tap target sit in the viewport, as 0..1 fractions. */
export interface SpotPlacement {
  /** The peeking figure's box. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The generous tap target's box, at least `MIN_TAP_BOX` across and down. */
  tap: { left: number; top: number; width: number; height: number };
  /** Whether any of the spot is inside the viewport (not cropped away). */
  visible: boolean;
}

/** The least size of the tap target, as a fraction of the viewport's width and height. */
export const MIN_TAP_BOX = 0.16;

/** The painting's width over its height when none is given: a 16:9 landscape. */
export const DEFAULT_PAINTING_ASPECT = 16 / 9;

/** A standing person's painted width over height (figure-scale.ts `NOMINAL_PAINT`). */
const DEFAULT_FIGURE_ASPECT = (0.85 - 0.15) / (0.879 - 0.078);

/** How tall the peeking buddy is, as a fraction of the painting's height. */
const DEFAULT_FIGURE_HEIGHT = 0.3;

/**
 * Where the peeking buddy and its tap target sit in a viewport the painting
 * covers (#805): the painting is scaled to cover the viewport edge to edge
 * (portrait viewports crop a landscape painting's sides, landscape viewports
 * crop a portrait painting's top and bottom), and the spot's painting-relative
 * middle is mapped through that crop. The figure's box is the buddy peeking
 * out, shaped by `figure`; the tap box is centered on the spot and never
 * smaller than `MIN_TAP_BOX` of the viewport across and down. Everything is
 * viewport-relative (0..1). `visible` is false when the cover crop has cut
 * the spot away entirely. Pure.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: SpotViewport,
  figure: SpotFigure = {},
  paintingAspect: number = DEFAULT_PAINTING_ASPECT,
): SpotPlacement {
  const vw = viewport.width > 0 ? viewport.width : 1;
  const vh = viewport.height > 0 ? viewport.height : 1;
  const aspect = paintingAspect > 0 && Number.isFinite(paintingAspect) ? paintingAspect : DEFAULT_PAINTING_ASPECT;

  // Cover: the painting is scaled by whichever factor fills the viewport, then
  // centered, so the overflow is cropped equally on both sides.
  const scale = Math.max(vw / aspect, vh);
  const drawnWidth = aspect * scale;
  const drawnHeight = scale;
  const offsetX = (vw - drawnWidth) / 2;
  const offsetY = (vh - drawnHeight) / 2;

  // The spot's middle, in viewport pixels and then as viewport fractions.
  const px = offsetX + spot.x * drawnWidth;
  const py = offsetY + spot.y * drawnHeight;
  const cx = px / vw;
  const cy = py / vh;

  // The peeking figure: its height is a share of the painting's drawn height,
  // its width follows its own shape, and its feet sit at the spot's middle.
  const figureHeight = (figure.height ?? DEFAULT_FIGURE_HEIGHT) * drawnHeight;
  const figureAspect = figure.aspect !== undefined && figure.aspect > 0 ? figure.aspect : DEFAULT_FIGURE_ASPECT;
  const figureWidth = figureHeight * figureAspect;
  const left = (px - figureWidth / 2) / vw;
  const top = (py - figureHeight) / vh;
  const width = figureWidth / vw;
  const height = figureHeight / vh;

  // The tap target: the spot's own radius mapped through the crop, then grown
  // to the generous minimum, centered on the spot's middle.
  const radiusPx = spot.tapRadius * drawnWidth;
  const tapWidth = Math.max((radiusPx * 2) / vw, MIN_TAP_BOX);
  const tapHeight = Math.max((radiusPx * 2) / vh, MIN_TAP_BOX);
  const tap = {
    left: cx - tapWidth / 2,
    top: cy - tapHeight / 2,
    width: tapWidth,
    height: tapHeight,
  };

  // Visible when the spot's middle is inside the viewport (with the tap
  // radius to spare): a cover crop that cut it away hides nothing.
  const visible = cx >= 0 && cx <= 1 && cy >= 0 && cy <= 1;

  return { left, top, width, height, tap, visible };
}
