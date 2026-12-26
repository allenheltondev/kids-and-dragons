/**
 * Where a friend can hide in Hide and Seek (#805, epic #801).
 *
 * Authored spots over paintings the game already has, the checks that keep
 * them playable, and the pure choice of where the next round happens. Nothing
 * here fetches or writes, and neither the camp catalog nor the authored spots
 * are changed by using them.
 *
 * Every number is a fraction of the painting (0,0 is its top left, 1,1 its
 * bottom right), so a spot stays on the same painted thing at any size. A
 * buddy peeks up over that thing: `x`,`y` is where its edge crosses the buddy,
 * and `occlusion` is the share of the buddy's height hidden below it.
 *
 * The positions follow the composition each backdrop was commissioned with
 * (docs/reviews/issues-397-400/): plants and benches in the Conservatory, the
 * telescope and desks in the Academy, all above the open standing band.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export interface HidingSpot {
  /** Unique across every setting, so a repeat can be told by id alone. */
  id: string;
  /** What a child would call the place. */
  label: string;
  x: number;
  y: number;
  /** Share of the buddy hidden, from the bottom up. */
  occlusion: number;
  /** How far from `x`,`y` a tap still counts, as a fraction of the painting. */
  tapRadius: number;
  /** Which part of the painting it is in. */
  area: "left" | "center" | "right";
}

export interface HidingSetting {
  /** A Field Guide place id: what the catalog lists once the household has been there. */
  settingId: string;
  /** Site-absolute painting the spots are measured on. */
  art: string;
  spots: HidingSpot[];
}

export const HIDING_SETTINGS: HidingSetting[] = [
  {
    settingId: "location.conservatory",
    art: "/assets/scenes/classes/conservatory.webp",
    spots: [
      { id: "conservatory-left-leaves", label: "Behind the big leaves", x: 0.13, y: 0.6, occlusion: 0.55, tapRadius: 0.1, area: "left" },
      { id: "conservatory-music-stand", label: "Behind the music stand", x: 0.5, y: 0.58, occlusion: 0.5, tapRadius: 0.1, area: "center" },
      { id: "conservatory-right-ferns", label: "Among the ferns", x: 0.87, y: 0.62, occlusion: 0.5, tapRadius: 0.1, area: "right" },
    ],
  },
  {
    settingId: "location.academy",
    art: "/assets/scenes/classes/academy.webp",
    spots: [
      { id: "academy-telescope", label: "Behind the big telescope", x: 0.2, y: 0.58, occlusion: 0.55, tapRadius: 0.1, area: "left" },
      { id: "academy-back-desk", label: "Behind the homework desk", x: 0.57, y: 0.63, occlusion: 0.5, tapRadius: 0.1, area: "center" },
      { id: "academy-side-desk", label: "Behind the desk by the wall", x: 0.85, y: 0.66, occlusion: 0.45, tapRadius: 0.1, area: "right" },
    ],
  },
];

const MIN_SETTINGS = 2;
const MIN_SPOTS = 3;
const MIN_TAP_RADIUS = 0.08;
const MIN_OCCLUSION = 0.25;
const MAX_OCCLUSION = 0.9;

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
const isFraction = (value: unknown): boolean => typeof value === "number" && value >= 0 && value <= 1;

/** What is wrong with one spot on its own. */
function spotProblems(spot: HidingSpot): HidingSpotErrorCode[] {
  const codes: HidingSpotErrorCode[] = [];
  if (!isFraction(spot.x) || !isFraction(spot.y)) codes.push("bad-coordinate");
  if (!(Number.isFinite(spot.tapRadius) && spot.tapRadius >= MIN_TAP_RADIUS)) codes.push("tap-too-small");
  if (!(spot.occlusion >= MIN_OCCLUSION && spot.occlusion <= MAX_OCCLUSION)) codes.push("occlusion-out-of-range");
  if (!hasText(spot.label)) codes.push("missing-label");
  return codes;
}

/**
 * Checks authored spots. Pass the Field Guide's place ids as `knownSettingIds`
 * to also catch a setting the content does not have; without them only an
 * empty id is caught.
 */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string>,
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const known = knownSettingIds === undefined ? null : new Set(knownSettingIds);
  if (new Set(settings.map((s) => s.settingId)).size < MIN_SETTINGS) errors.push({ code: "too-few-settings" });
  const seen = new Set<string>();
  for (const setting of settings) {
    const { settingId } = setting;
    if (!hasText(settingId) || (known && !known.has(settingId))) errors.push({ code: "missing-setting", settingId });
    if (!hasText(setting.art)) errors.push({ code: "missing-art", settingId });
    const spots = setting.spots ?? [];
    if (spots.length < MIN_SPOTS) errors.push({ code: "too-few-spots", settingId });
    for (const spot of spots) {
      if (seen.has(spot.id)) errors.push({ code: "duplicate-spot", settingId, spotId: spot.id });
      seen.add(spot.id);
      for (const code of spotProblems(spot)) errors.push({ code, settingId, spotId: spot.id });
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface SelectHidingSpotOptions {
  /** Returns [0, 1), like `Math.random`. */
  random?: () => number;
  /** The last round's spot, skipped while there is any other. */
  previousSpotId?: string | null;
  /** A friend the child asked for, used only if they are in the selected crew. */
  friendId?: string | null;
  settings?: readonly HidingSetting[];
}

export type HidingSpotSelection =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

/** One of a non-empty list; a stray `random` still lands inside it. */
function pick<T>(list: readonly T[], random: () => number): T {
  const index = Math.floor(random() * list.length) || 0;
  return list[Math.min(list.length - 1, Math.max(0, index))]!;
}

/**
 * The next round: a spot in a setting the household has visited, and a friend
 * of the selected crew to hide there (the one asked for, else the hero's
 * buddy, else any). A spot that fails its checks is never dealt.
 */
export function selectHidingSpot(catalog: CampGameCatalog, options: SelectHidingSpotOptions = {}): HidingSpotSelection {
  const { random = Math.random, previousSpotId, friendId, settings = HIDING_SETTINGS } = options;

  const visited = new Set(catalog.settings.filter((s) => s.art !== null).map((s) => s.id));
  const places = settings
    .filter((setting) => visited.has(setting.settingId) && hasText(setting.art))
    .flatMap((setting) =>
      setting.spots.filter((spot) => spotProblems(spot).length === 0).map((spot) => ({ setting, spot })),
    );
  if (places.length === 0) return { ok: false, reason: "no-visited-setting" };

  // Only a friend with a picture can be shown peeking out.
  const friends = catalog.friends.filter((f) => f.art !== null);
  if (friends.length === 0) return { ok: false, reason: "no-friend" };
  const preferred =
    friends.find((f) => f.id === friendId) ?? friends.find((f) => f.id === catalog.buddy?.id);

  const fresh = places.filter(({ spot }) => spot.id !== previousSpotId);
  const { setting, spot } = pick(fresh.length > 0 ? fresh : places, random);
  return { ok: true, setting, spot, friend: preferred ?? pick(friends, random) };
}

/** Whether a tap, in painting fractions, counts as finding the buddy at this spot. */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }): boolean {
  return Math.hypot(point.x - spot.x, point.y - spot.y) <= spot.tapRadius;
}

export interface Size {
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Every box is in fractions of the viewport. */
export interface SpotPlacement extends Box {
  /** Where a tap counts: at least 0.16 each way, around the part that shows. */
  tap: Box;
  /** False only when there is nothing to draw (no viewport, or a spot with no position). */
  visible: boolean;
  /**
   * Where to draw the painting: a cover crop, centred unless this spot needs
   * it slid over to stay on screen. Draw it anywhere else and the buddy no
   * longer lines up with what hides it.
   */
  painting: Box;
}

/** The class-place backdrops are 1920 x 1080. */
const PAINTING_ASPECT = 16 / 9;
/** A buddy's longest side, as a share of the painting's height and, at most, of the viewport. */
const BUDDY_OF_PAINTING = 0.3;
const BUDDY_OF_VIEWPORT = 0.45;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const isSize = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Where to draw the buddy over a cover-cropped painting. The box is the whole
 * figure; the caller clips the bottom `spot.occlusion` of it so the painting
 * shows there. `figure` is the shape of the drawing itself (only its
 * proportions matter), square when not known.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: Size,
  figure?: Size,
  paintingAspect: number = PAINTING_ASPECT,
): SpotPlacement {
  const { width: W, height: H } = viewport;
  if (!isSize(W) || !isSize(H) || !Number.isFinite(spot.x) || !Number.isFinite(spot.y)) {
    const none = { left: 0, top: 0, width: 0, height: 0 };
    return { ...none, tap: { ...none }, visible: false, painting: { ...none } };
  }

  const aspect = isSize(paintingAspect) ? paintingAspect : PAINTING_ASPECT;
  const paintingWidth = Math.max(W, H * aspect);
  const paintingHeight = Math.max(H, W / aspect);

  const shape = figure && isSize(figure.width) && isSize(figure.height) ? figure : { width: 1, height: 1 };
  const side = Math.min(BUDDY_OF_PAINTING * paintingHeight, BUDDY_OF_VIEWPORT * Math.min(W, H));
  const longest = Math.max(shape.width, shape.height);
  const width = (side * shape.width) / longest / W;
  const height = (side * shape.height) / longest / H;
  const showing = 1 - (clamp(spot.occlusion, MIN_OCCLUSION, MAX_OCCLUSION) || 0.5);

  // Centred crop first, then slide the painting by however far the buddy had
  // to move to get on screen, without uncovering an edge.
  const centreX = (W - paintingWidth) / 2;
  const centreY = (H - paintingHeight) / 2;
  const idealLeft = (centreX + clamp(spot.x, 0, 1) * paintingWidth) / W - width / 2;
  const idealTop = (centreY + clamp(spot.y, 0, 1) * paintingHeight) / H - height * showing;
  const left = clamp(idealLeft, 0, 1 - width);
  const top = clamp(idealTop, 0, 1 - height);
  const painting = {
    left: clamp(centreX / W + left - idealLeft, 1 - paintingWidth / W, 0),
    top: clamp(centreY / H + top - idealTop, 1 - paintingHeight / H, 0),
    width: paintingWidth / W,
    height: paintingHeight / H,
  };

  const reach = 2 * Math.max(MIN_TAP_RADIUS, spot.tapRadius || 0);
  const tapWidth = Math.min(1, Math.max(reach, width));
  const tapHeight = Math.min(1, Math.max(reach, height * showing));
  const tap = {
    left: clamp(left + width / 2 - tapWidth / 2, 0, 1 - tapWidth),
    top: clamp(top + (height * showing) / 2 - tapHeight / 2, 0, 1 - tapHeight),
    width: tapWidth,
    height: tapHeight,
  };

  return { left, top, width, height, tap, visible: true, painting };
}
