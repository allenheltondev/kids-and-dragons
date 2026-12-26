/**
 * Hide and Seek's hiding places (#805, epic #801): painted settings from the
 * Field Guide, the spots a buddy can hide at in each, and the pure rules for
 * picking one and drawing it.
 *
 * A spot is recorded against the painting, not the screen: every coordinate is
 * a fraction of the painting's width (x) or height (y). `x, y` is the middle
 * of the part that peeks out, `area` is the room the whole buddy has there
 * (smaller further back), `peek` is the side of the scenery the buddy shows
 * past and `occlusion` is the share of the buddy hidden behind it. The line it
 * is cut off at comes from the spot alone, so it stays on the painted edge
 * whatever shape the buddy is.
 *
 * The coordinates were placed from each painting's commission brief
 * (docs/campaigns/gemfall-illustrations.md and
 * docs/reviews/issues-397-400/prompts.json), not from the finished pixels.
 *
 * Nothing here fetches or writes: the catalog (camp-game-catalog.ts) says what
 * the household has visited, and neither it nor the settings are mutated.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

/** The smallest tap radius a spot may have, as a fraction of the painting. */
export const MIN_TAP_RADIUS = 0.08;
/** Below this the buddy is hardly hiding. */
export const MIN_OCCLUSION = 0.25;
/** Above this too little peeks out to recognize. */
export const MAX_OCCLUSION = 0.9;

const MIN_SETTINGS = 2;
const MIN_SPOTS = 3;
/** Every painting used here is 16:9. */
const PAINTING_ASPECT = 16 / 9;
/** How far inside the screen's edge a cropped-off buddy is brought, as a fraction of the screen. */
const FRAME_MARGIN = 0.02;

export interface HidingSpot {
  /** Unique across every setting, so the last spot can be named on its own. */
  id: string;
  label: string;
  x: number;
  y: number;
  occlusion: number;
  tapRadius: number;
  area: { width: number; height: number };
  /** `top`: peeks over the scenery. `left`/`right`: peeks out of that side of it. */
  peek: "top" | "left" | "right";
}

export interface HidingSetting {
  /** The Field Guide place id, as the catalog's `settings` name it. */
  settingId: string;
  /** That place's painting. */
  art: string;
  spots: HidingSpot[];
}

export const HIDING_SETTINGS: HidingSetting[] = [
  {
    // A closed stone arch in marsh water, reeds tied round its foot and framing the edges.
    settingId: "location.hollow_gate",
    art: "/assets/scenes/gemfall/hollow-gate.webp",
    spots: [
      { id: "hollow-gate-left-reeds", label: "In the reeds on the left", x: 0.13, y: 0.6, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "top" },
      { id: "hollow-gate-gate-foot", label: "Behind the knotted reeds under the gate", x: 0.5, y: 0.63, occlusion: 0.6, tapRadius: 0.1, area: { width: 0.11, height: 0.2 }, peek: "top" },
      { id: "hollow-gate-right-pillar", label: "Round the side of the stone arch", x: 0.7, y: 0.52, occlusion: 0.5, tapRadius: 0.1, area: { width: 0.11, height: 0.2 }, peek: "right" },
      { id: "hollow-gate-right-reeds", label: "In the reeds on the right", x: 0.87, y: 0.6, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "top" },
    ],
  },
  {
    // A greenhouse music room: plants down both sides, a music stand at back centre, benches at the back edges.
    settingId: "location.conservatory",
    art: "/assets/scenes/classes/conservatory.webp",
    spots: [
      { id: "conservatory-left-ferns", label: "Behind the big ferns", x: 0.13, y: 0.55, occlusion: 0.5, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "right" },
      { id: "conservatory-music-stand", label: "Behind the music stand", x: 0.5, y: 0.52, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.1, height: 0.18 }, peek: "top" },
      { id: "conservatory-back-bench", label: "Behind the bench", x: 0.26, y: 0.63, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.11, height: 0.2 }, peek: "top" },
      { id: "conservatory-right-leaves", label: "Under the broad leaves", x: 0.87, y: 0.55, occlusion: 0.5, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "left" },
    ],
  },
  {
    // A roofless tower classroom: a brass telescope at back left, desks along the back and sides.
    settingId: "location.academy",
    art: "/assets/scenes/classes/academy.webp",
    spots: [
      { id: "academy-telescope", label: "Beside the brass telescope", x: 0.3, y: 0.52, occlusion: 0.5, tapRadius: 0.1, area: { width: 0.11, height: 0.2 }, peek: "right" },
      { id: "academy-left-desk", label: "Behind a desk on the left", x: 0.12, y: 0.65, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "top" },
      { id: "academy-back-desk", label: "Behind a desk at the back", x: 0.64, y: 0.6, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.1, height: 0.18 }, peek: "top" },
      { id: "academy-right-desk", label: "Behind a desk on the right", x: 0.87, y: 0.65, occlusion: 0.55, tapRadius: 0.1, area: { width: 0.12, height: 0.22 }, peek: "top" },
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

const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const within = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const isSize = (value: unknown): boolean => within(value, Number.MIN_VALUE, 1);

/** What is wrong with one spot on its own. */
function spotFaults(spot: HidingSpot): HidingSpotErrorCode[] {
  const faults: HidingSpotErrorCode[] = [];
  if (!within(spot.x, 0, 1) || !within(spot.y, 0, 1) || !isSize(spot.area?.width) || !isSize(spot.area?.height)) {
    faults.push("bad-coordinate");
  }
  if (!within(spot.tapRadius, MIN_TAP_RADIUS, 1)) faults.push("tap-too-small");
  if (!within(spot.occlusion, MIN_OCCLUSION, MAX_OCCLUSION)) faults.push("occlusion-out-of-range");
  if (!isText(spot.label)) faults.push("missing-label");
  return faults;
}

/**
 * Checks authored settings. `knownSettingIds` is what a setting id may be;
 * left out, it is the places `HIDING_SETTINGS` was authored for.
 */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds: Iterable<string> = HIDING_SETTINGS.map((setting) => setting.settingId),
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const known = new Set(knownSettingIds);
  if (new Set(settings.map((setting) => setting.settingId)).size < MIN_SETTINGS) {
    errors.push({ code: "too-few-settings" });
  }
  const seen = new Set<string>();
  for (const setting of settings) {
    const { settingId } = setting;
    if (!isText(settingId) || !known.has(settingId)) errors.push({ code: "missing-setting", settingId });
    if (!isText(setting.art)) errors.push({ code: "missing-art", settingId });
    const spots = setting.spots ?? [];
    if (spots.length < MIN_SPOTS) errors.push({ code: "too-few-spots", settingId });
    for (const spot of spots) {
      if (seen.has(spot.id)) errors.push({ code: "duplicate-spot", spotId: spot.id, settingId });
      seen.add(spot.id);
      for (const code of spotFaults(spot)) errors.push({ code, spotId: spot.id, settingId });
    }
  }
  return { ok: errors.length === 0, errors };
}

export type HidingSpotSelection =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

export interface SelectHidingSpotOptions {
  /** Returns [0, 1); defaults to `Math.random`. */
  random?: () => number;
  /** The last round's spot, skipped while there is any other. */
  previousSpotId?: string | null;
  /** A friend asked for by name; ignored unless that friend is in the catalog's crew. */
  friendId?: string | null;
  settings?: readonly HidingSetting[];
}

function pick<T>(pool: readonly T[], random: () => number): T {
  const at = Math.floor(random() * pool.length);
  return pool[Number.isFinite(at) ? Math.min(Math.max(at, 0), pool.length - 1) : 0]!;
}

/**
 * A spot in a setting the household has visited, and who hides there: the
 * friend asked for, else the hero's buddy, else any friend of the crew with a
 * picture. Spots that would fail validation are never dealt.
 */
export function selectHidingSpot(
  catalog: CampGameCatalog,
  options: SelectHidingSpotOptions = {},
): HidingSpotSelection {
  const { random = Math.random, previousSpotId, friendId, settings = HIDING_SETTINGS } = options;
  const visited = new Set(catalog.settings.map((entry) => entry.id));
  const places = settings
    .filter((setting) => visited.has(setting.settingId) && isText(setting.art))
    .flatMap((setting) =>
      setting.spots.filter((spot) => spotFaults(spot).length === 0).map((spot) => ({ setting, spot })),
    );
  if (places.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = catalog.friends.filter((friend) => isText(friend.art));
  if (friends.length === 0) return { ok: false, reason: "no-friend" };

  const others = places.filter(({ spot }) => spot.id !== previousSpotId);
  const { setting, spot } = pick(others.length > 0 ? others : places, random);
  const friend =
    friends.find((candidate) => candidate.id === friendId) ??
    friends.find((candidate) => candidate.id === catalog.buddy?.id) ??
    pick(friends, random);
  return { ok: true, setting, friend, spot };
}

/** Whether a tap, in painting fractions like the spot itself, found the buddy. */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }): boolean {
  const radius = Math.max(MIN_TAP_RADIUS, spot.tapRadius || 0);
  return Math.hypot(point.x - spot.x, point.y - spot.y) <= radius + 1e-9;
}

/** A box as fractions of the viewport's width and height. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement extends Box {
  /** The box to make tappable. */
  tap: Box;
  /** False only when the viewport or the spot cannot be drawn at all. */
  visible: boolean;
  /** The part of the buddy's box to show; the rest is behind the scenery. */
  shown: Box;
  /** Where to draw the painting: it covers the viewport, and `left, top, width, height` sit on it. */
  painting: Box;
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);
const positive = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Where the painting starts along one axis: centered as a cover crop is, moved
 * only as far as it takes to bring `[from, to]` (painting fractions) on screen.
 */
function cropStart(size: number, from: number, to: number): number {
  const min = FRAME_MARGIN - from * size;
  const max = 1 - FRAME_MARGIN - to * size;
  const centered = (1 - size) / 2;
  const wanted = min <= max ? clamp(centered, min, max) : 0.5 - ((from + to) / 2) * size;
  return clamp(wanted, 1 - size, 0);
}

/**
 * Draws a spot on a screen that shows the painting as a cover crop. `viewport`
 * is in any unit; `figure` is the shape of what is painted of the buddy, its
 * transparent margins left out, so that what shows is the buddy and not empty
 * canvas. The returned boxes are the buddy's (hidden part included), the part
 * to show, the tap target and the painting, all as fractions of the viewport.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure: { width: number; height: number } = { width: 1, height: 1 },
  paintingAspect: number = PAINTING_ASPECT,
): SpotPlacement {
  const aspect = positive(paintingAspect) ? paintingAspect : PAINTING_ASPECT;
  if (![viewport.width, viewport.height].every(positive) || ![spot.x, spot.y].every(Number.isFinite)) {
    const none = { left: 0, top: 0, width: 0, height: 0 };
    return { ...none, tap: { ...none }, shown: { ...none }, painting: { ...none }, visible: false };
  }
  const screen = viewport.width / viewport.height;
  // The painting's size under `object-fit: cover`, in viewport widths and heights.
  const wide = Math.max(1, aspect / screen);
  const tall = Math.max(1, screen / aspect);

  // The buddy, as large as fits the spot's room without being stretched.
  const room = {
    width: isSize(spot.area?.width) ? spot.area.width : 0.1,
    height: isSize(spot.area?.height) ? spot.area.height : 0.2,
  };
  const shape = positive(figure.width) && positive(figure.height) ? figure.width / figure.height : 1;
  const height = Math.min(room.height, (room.width * aspect) / shape);
  const width = (height * shape) / aspect;

  // Cut the buddy off at the scenery's edge; all in painting fractions.
  const share = 1 - clamp(spot.occlusion || 0, MIN_OCCLUSION, MAX_OCCLUSION);
  const body = { left: spot.x - width / 2, top: spot.y - height / 2, width, height };
  const shown = { ...body };
  if (spot.peek === "left" || spot.peek === "right") {
    const out = spot.peek === "right" ? 1 : -1;
    const edge = spot.x - (out * room.width * share) / 2;
    shown.width = width * share;
    shown.left = out > 0 ? edge : edge - shown.width;
    body.left = out > 0 ? edge + shown.width - width : shown.left;
  } else {
    const edge = spot.y + (room.height * share) / 2;
    shown.height = height * share;
    shown.top = edge - shown.height;
    body.top = shown.top;
  }

  const left = cropStart(wide, body.left, body.left + body.width);
  const top = cropStart(tall, body.top, body.top + body.height);
  const onScreen: Box = {
    left: left + body.left * wide,
    top: top + body.top * tall,
    width: Math.min(body.width * wide, 1),
    height: Math.min(body.height * tall, 1),
  };
  // Only a spot hanging off the painting itself can still be off screen here.
  const framed = { ...onScreen, left: clamp(onScreen.left, 0, 1 - onScreen.width), top: clamp(onScreen.top, 0, 1 - onScreen.height) };

  const radius = Math.max(MIN_TAP_RADIUS, spot.tapRadius || 0);
  const tapWidth = Math.min(2 * radius * wide, 1);
  const tapHeight = Math.min(2 * radius * tall, 1);

  return {
    ...framed,
    shown: {
      left: framed.left + (shown.left - body.left) * wide,
      top: framed.top + (shown.top - body.top) * tall,
      width: Math.min(shown.width * wide, framed.width),
      height: Math.min(shown.height * tall, framed.height),
    },
    tap: {
      left: clamp(left + spot.x * wide - tapWidth / 2, 0, 1 - tapWidth),
      top: clamp(top + spot.y * tall - tapHeight / 2, 0, 1 - tapHeight),
      width: tapWidth,
      height: tapHeight,
    },
    painting: { left, top, width: wide, height: tall },
    visible: true,
  };
}
