/**
 * Where a buddy can hide for Camp Games' Hide and Seek (#805, epic #801).
 *
 * The settings are class rooms a child can have visited (their Field Guide
 * ids), each drawn with its own existing painting. Every coordinate is a
 * fraction of that painting, not of a screen: `x`, `y` is the middle of the
 * hidden figure, and `occlusion` is the share of its height, from the feet up,
 * that the painted thing named by `label` covers, so the head peeks out. A
 * renderer clips that share away and places the rest with `spotPlacement`.
 *
 * The spots were laid out from the paintings' recorded compositions
 * (docs/reviews/issues-397-400/prompts.json and remaining-prompts.json). After
 * a repaint, or before trusting a new spot, look at it on the painting.
 *
 * Selection reads the spoiler-safe catalog (camp-game-catalog.ts), so only a
 * room the household has found and a friend of the selected crew can come up.
 * Nothing here fetches or writes, and neither the catalog nor the settings are
 * mutated.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export interface HidingSpot {
  /** Unique across every setting, so the last spot played can be named. */
  id: string;
  /** Where the buddy is, in words a child can follow. */
  label: string;
  x: number;
  y: number;
  occlusion: number;
  /** Radius of the tap circle, in painting fractions (`isTapOnSpot`). */
  tapRadius: number;
  /** The side of the painting, for a hint. */
  area: "left" | "middle" | "right";
}

export interface HidingSetting {
  /** A Field Guide place id. */
  settingId: string;
  /** That place's painting, 16:9. */
  art: string;
  spots: HidingSpot[];
}

export const HIDING_SETTINGS: HidingSetting[] = [
  {
    settingId: "location.conservatory",
    art: "/assets/scenes/classes/conservatory.webp",
    spots: [
      { id: "conservatory.left-leaves", label: "Behind the big leaves on the left", x: 0.14, y: 0.62, occlusion: 0.5, tapRadius: 0.1, area: "left" },
      { id: "conservatory.music-stand", label: "Behind the music stand", x: 0.5, y: 0.6, occlusion: 0.45, tapRadius: 0.09, area: "middle" },
      { id: "conservatory.right-ferns", label: "Behind the ferns on the right", x: 0.86, y: 0.63, occlusion: 0.5, tapRadius: 0.1, area: "right" },
    ],
  },
  {
    settingId: "location.academy",
    art: "/assets/scenes/classes/academy.webp",
    spots: [
      { id: "academy.telescope", label: "Behind the big telescope", x: 0.2, y: 0.55, occlusion: 0.45, tapRadius: 0.1, area: "left" },
      { id: "academy.back-desk", label: "Behind a desk at the back", x: 0.55, y: 0.63, occlusion: 0.55, tapRadius: 0.09, area: "middle" },
      { id: "academy.side-desk", label: "Behind a desk on the right", x: 0.84, y: 0.66, occlusion: 0.5, tapRadius: 0.1, area: "right" },
    ],
  },
  {
    settingId: "location.rookery",
    art: "/assets/scenes/classes/rookery.webp",
    spots: [
      { id: "rookery.left-chimney", label: "Behind the chimney pots on the left", x: 0.13, y: 0.57, occlusion: 0.5, tapRadius: 0.1, area: "left" },
      { id: "rookery.back-chimney", label: "Behind the chimney pots at the back", x: 0.47, y: 0.62, occlusion: 0.55, tapRadius: 0.09, area: "middle" },
      { id: "rookery.right-chimney", label: "Behind the chimney pots on the right", x: 0.87, y: 0.56, occlusion: 0.45, tapRadius: 0.1, area: "right" },
    ],
  },
];

const MIN_SETTINGS = 2;
const MIN_SPOTS = 3;
const MIN_TAP_RADIUS = 0.08;
const MIN_OCCLUSION = 0.25;
const MAX_OCCLUSION = 0.9;
/** The smallest tap box, as a share of the viewport. */
const MIN_TAP_BOX = 2 * MIN_TAP_RADIUS;
const PAINTING_ASPECT = 16 / 9;
/** The hidden figure's longer side, as a share of the painting's height. */
const FIGURE_SIZE = 0.2;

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

const hasText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const within = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const positive = (value: number): boolean => Number.isFinite(value) && value > 0;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** What is wrong with one spot on its own. */
function spotErrors(spot: HidingSpot | null | undefined): HidingSpotErrorCode[] {
  const codes: HidingSpotErrorCode[] = [];
  if (!within(spot?.x, 0, 1) || !within(spot?.y, 0, 1)) codes.push("bad-coordinate");
  if (!within(spot?.tapRadius, MIN_TAP_RADIUS, 1)) codes.push("tap-too-small");
  if (!within(spot?.occlusion, MIN_OCCLUSION, MAX_OCCLUSION)) codes.push("occlusion-out-of-range");
  if (!hasText(spot?.id) || !hasText(spot?.label)) codes.push("missing-label");
  return codes;
}

/**
 * Checks authored settings. With `knownSettingIds` (the Field Guide's place
 * ids), a setting that names none of them is `missing-setting`.
 */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string>,
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const known = knownSettingIds === undefined ? null : new Set(knownSettingIds);
  const settingIds = new Set<string>();
  const spotIds = new Set<string>();

  for (const setting of settings) {
    const settingId = setting?.settingId;
    const at = hasText(settingId) ? { settingId } : {};
    if (!hasText(settingId) || (known && !known.has(settingId))) errors.push({ code: "missing-setting", ...at });
    else settingIds.add(settingId);
    if (!hasText(setting?.art)) errors.push({ code: "missing-art", ...at });
    const spots = Array.isArray(setting?.spots) ? setting.spots : [];
    if (spots.length < MIN_SPOTS) errors.push({ code: "too-few-spots", ...at });
    for (const spot of spots) {
      const where = hasText(spot?.id) ? { ...at, spotId: spot.id } : at;
      for (const code of spotErrors(spot)) errors.push({ code, ...where });
      if (!hasText(spot?.id)) continue;
      if (spotIds.has(spot.id)) errors.push({ code: "duplicate-spot", ...where });
      spotIds.add(spot.id);
    }
  }
  if (settingIds.size < MIN_SETTINGS) errors.push({ code: "too-few-settings" });
  return { ok: errors.length === 0, errors };
}

export interface SelectHidingSpotOptions {
  /** 0 up to 1, like `Math.random`. */
  random?: () => number;
  /** The spot played last, passed over while there is another. */
  previousSpotId?: string | null;
  /** A friend asked for; ignored unless the crew has that friend. */
  friendId?: string | null;
  settings?: readonly HidingSetting[];
}

export type HidingSpotSelection =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

/**
 * One round: a visited setting's spot, and the friend who hides there (the one
 * asked for, else the hero's buddy, else any friend of the crew). A friend
 * needs a picture to hide, and a broken spot is never dealt.
 */
export function selectHidingSpot(catalog: CampGameCatalog, options: SelectHidingSpotOptions = {}): HidingSpotSelection {
  const { random = Math.random, previousSpotId, friendId, settings = HIDING_SETTINGS } = options;
  const pick = <T>(list: readonly T[]): T => list[clamp(Math.floor(random() * list.length) || 0, 0, list.length - 1)]!;

  const visited = new Set(catalog.settings.map((entry) => entry.id));
  const places = settings
    .filter((setting) => visited.has(setting.settingId) && hasText(setting.art))
    .flatMap((setting) => setting.spots.filter((spot) => spotErrors(spot).length === 0).map((spot) => ({ setting, spot })));
  if (places.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = catalog.friends.filter((entry) => hasText(entry.art));
  if (friends.length === 0) return { ok: false, reason: "no-friend" };
  const friend =
    friends.find((entry) => entry.id === friendId) ?? friends.find((entry) => entry.isBuddy) ?? pick(friends);

  const fresh = places.filter(({ spot }) => spot.id !== previousSpotId);
  return { ok: true, friend, ...pick(fresh.length > 0 ? fresh : places) };
}

/** Whether a tap, in painting fractions, finds the spot. */
export function isTapOnSpot(spot: HidingSpot, tap: { x: number; y: number }): boolean {
  const radius = Math.max(MIN_TAP_RADIUS, spot.tapRadius || 0);
  return Math.hypot(tap.x - spot.x, tap.y - spot.y) <= radius;
}

/** Shares of the viewport. */
export interface PlacementBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement extends PlacementBox {
  /** Covers the whole figure box, and is never under 0.16 of the viewport a side. */
  tap: PlacementBox;
  /** False only when there is nothing to place: a bad coordinate or viewport. */
  visible: boolean;
  /**
   * The painting's `object-position`, as fractions, for the `object-fit: cover`
   * crop these boxes are measured on. Centered unless the spot needs a pan.
   */
  objectPosition: { x: number; y: number };
}

/**
 * One axis of the cover crop: pans from center only as far as the spot needs.
 * `rendered` is the painting's length in viewports (1 or more).
 */
function placeAxis(at: number, rendered: number, size: number, tap: number) {
  const reach = Math.max(size, tap) / 2;
  const offset = clamp(clamp((1 - rendered) / 2, reach - at * rendered, 1 - reach - at * rendered), 1 - rendered, 0);
  const center = offset + at * rendered;
  return {
    start: clamp(center - size / 2, 0, 1 - size),
    tapStart: clamp(center - tap / 2, 0, 1 - tap),
    position: rendered > 1 ? offset / (1 - rendered) : 0.5,
  };
}

/**
 * Where to draw a hidden figure and its tap target over a painting covering
 * `viewport`. `figure` is the painted figure's shape (only width against height
 * matters); the box holds the whole figure, `spot.occlusion` of it covered.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure: { width: number; height: number } = { width: 1, height: 1 },
  paintingAspect: number = PAINTING_ASPECT,
): SpotPlacement {
  if (!within(spot.x, 0, 1) || !within(spot.y, 0, 1) || !positive(viewport.width) || !positive(viewport.height)) {
    const nowhere = { left: 0, top: 0, width: 0, height: 0 };
    return { ...nowhere, tap: { ...nowhere }, visible: false, objectPosition: { x: 0.5, y: 0.5 } };
  }
  const screen = viewport.width / viewport.height;
  const painting = positive(paintingAspect) ? paintingAspect : PAINTING_ASPECT;
  const shape = positive(figure.width) && positive(figure.height) ? figure.width / figure.height : 1;
  const renderedWidth = Math.max(1, painting / screen);
  const renderedHeight = Math.max(1, screen / painting);

  const tall = (FIGURE_SIZE * renderedHeight) / Math.max(1, shape);
  const wide = (tall * shape) / screen;
  const shrink = Math.min(1, 1 / wide, 1 / tall);
  const width = wide * shrink;
  const height = tall * shrink;

  const diameter = 2 * Math.max(MIN_TAP_RADIUS, spot.tapRadius || 0);
  const tapWidth = Math.min(1, Math.max(MIN_TAP_BOX, diameter, width));
  const tapHeight = Math.min(1, Math.max(MIN_TAP_BOX, diameter, height));

  const across = placeAxis(spot.x, renderedWidth, width, tapWidth);
  const down = placeAxis(spot.y, renderedHeight, height, tapHeight);
  return {
    left: across.start,
    top: down.start,
    width,
    height,
    tap: { left: across.tapStart, top: down.tapStart, width: tapWidth, height: tapHeight },
    visible: true,
    objectPosition: { x: across.position, y: down.position },
  };
}
