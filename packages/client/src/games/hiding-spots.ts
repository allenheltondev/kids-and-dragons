/**
 * Hide and Seek hiding spots (#805, epic #801; reads the catalog of #802).
 *
 * Spots are authored on existing painted settings (Field Guide places). All
 * coordinates are fractions of the painting (0,0 top-left, 1,1 bottom-right),
 * so they hold under any crop. `occlusion` is the fraction of the buddy the
 * painting hides (0.25 to 0.9): the rest peeks out, so a recognizable part is
 * always seen. `tapRadius` is a fraction of the painting's width and is
 * generous, so a small hand can reach it.
 *
 * Everything here is pure: no fetch, no writes, and the catalog is only read.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export type HidingArea = "foreground" | "midground" | "background";

export interface HidingSpot {
  id: string;
  label: string;
  /** Centre of the peeking part, 0..1 across the painting. */
  x: number;
  /** Centre of the peeking part, 0..1 down the painting. */
  y: number;
  /** Fraction of the buddy the painting hides, MIN_OCCLUSION..MAX_OCCLUSION. */
  occlusion: number;
  /** Tap radius as a fraction of the painting's width, at least MIN_TAP_RADIUS. */
  tapRadius: number;
  /** How deep in the painting the spot is; deeper hides a smaller buddy. */
  area: HidingArea;
}

export interface HidingSetting {
  /** A Field Guide place id (`content/field-guide.json`). */
  settingId: string;
  /** Site-absolute painting of that place. */
  art: string;
  spots: HidingSpot[];
}

export const MIN_TAP_RADIUS = 0.08;
export const MIN_OCCLUSION = 0.25;
export const MAX_OCCLUSION = 0.9;
export const MIN_TAP_BOX = 0.16;
const MIN_SETTINGS = 2;
const MIN_SPOTS = 3;

export const HIDING_SETTINGS: HidingSetting[] = [
  {
    settingId: "biome.enchanted_woods",
    art: "/assets/biomes/enchanted_woods/portrait.webp",
    spots: [
      { id: "woods-big-trunk", label: "Behind the big tree", x: 0.25, y: 0.6, occlusion: 0.6, tapRadius: 0.11, area: "foreground" },
      { id: "woods-fern-patch", label: "In the ferns", x: 0.62, y: 0.82, occlusion: 0.5, tapRadius: 0.1, area: "foreground" },
      { id: "woods-far-roots", label: "Among the far roots", x: 0.8, y: 0.5, occlusion: 0.7, tapRadius: 0.1, area: "background" },
    ],
  },
  {
    settingId: "biome.whispering_marsh",
    art: "/assets/biomes/whispering_marsh/portrait.webp",
    spots: [
      { id: "marsh-reeds", label: "In the tall reeds", x: 0.2, y: 0.7, occlusion: 0.65, tapRadius: 0.11, area: "foreground" },
      { id: "marsh-log", label: "Behind the old log", x: 0.55, y: 0.65, occlusion: 0.55, tapRadius: 0.1, area: "midground" },
      { id: "marsh-mist", label: "In the mist", x: 0.78, y: 0.4, occlusion: 0.8, tapRadius: 0.12, area: "background" },
    ],
  },
  {
    settingId: "biome.plains",
    art: "/assets/biomes/plains/portrait.webp",
    spots: [
      { id: "plains-tall-grass", label: "In the tall grass", x: 0.3, y: 0.78, occlusion: 0.6, tapRadius: 0.11, area: "foreground" },
      { id: "plains-boulder", label: "Behind the boulder", x: 0.7, y: 0.62, occlusion: 0.55, tapRadius: 0.1, area: "midground" },
      { id: "plains-far-hill", label: "Over the far hill", x: 0.45, y: 0.4, occlusion: 0.75, tapRadius: 0.1, area: "background" },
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

const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isFraction = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/** Checks authored spots; `knownSettingIds` (the Field Guide's places) makes an unknown setting an error. */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string>,
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const list = Array.isArray(settings) ? settings : [];
  const known = knownSettingIds ? new Set(knownSettingIds) : null;
  if (list.length < MIN_SETTINGS) errors.push({ code: "too-few-settings" });
  const seen = new Set<string>();
  for (const setting of list) {
    const settingId = isText(setting?.settingId) ? setting.settingId : "";
    const at = { settingId };
    if (!settingId || (known && !known.has(settingId))) errors.push({ code: "missing-setting", ...at });
    if (!isText(setting?.art)) errors.push({ code: "missing-art", ...at });
    const spots = Array.isArray(setting?.spots) ? setting.spots : [];
    if (spots.length < MIN_SPOTS) errors.push({ code: "too-few-spots", ...at });
    for (const spot of spots) {
      const spotId = isText(spot?.id) ? spot.id : "";
      const where = { spotId, ...at };
      if (!spotId || seen.has(spotId)) errors.push({ code: "duplicate-spot", ...where });
      seen.add(spotId);
      if (!isText(spot?.label)) errors.push({ code: "missing-label", ...where });
      if (!isFraction(spot?.x) || !isFraction(spot?.y)) errors.push({ code: "bad-coordinate", ...where });
      if (typeof spot?.tapRadius !== "number" || !(spot.tapRadius >= MIN_TAP_RADIUS) || spot.tapRadius > 1) {
        errors.push({ code: "tap-too-small", ...where });
      }
      if (typeof spot?.occlusion !== "number" || !(spot.occlusion >= MIN_OCCLUSION && spot.occlusion <= MAX_OCCLUSION)) {
        errors.push({ code: "occlusion-out-of-range", ...where });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface SelectOptions {
  /** A source of numbers in [0, 1); defaults to Math.random. */
  random?: () => number;
  /** The spot of the last round, avoided when another exists. */
  previousSpotId?: string | null;
  /** A friend to hide, honoured only when that friend is in the selected crew. */
  friendId?: string | null;
  /** Authored settings; defaults to HIDING_SETTINGS. */
  settings?: readonly HidingSetting[];
}

export type SelectResult =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

const pick = <T>(items: readonly T[], random: () => number): T => {
  const r = random();
  const n = Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999999) : 0;
  return items[Math.floor(n * items.length)] as T;
};

/** Picks a spot in a visited setting and a friend of the selected crew to hide there. */
export function selectHidingSpot(catalog: CampGameCatalog, options: SelectOptions = {}): SelectResult {
  const random = options.random ?? Math.random;
  const visited = new Set((catalog?.settings ?? []).map((s) => s.id));
  const authored = (options.settings ?? HIDING_SETTINGS).filter(
    (s) => visited.has(s.settingId) && isText(s.art) && Array.isArray(s.spots),
  );
  const choices = authored.flatMap((setting) => setting.spots.map((spot) => ({ setting, spot })));
  if (choices.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = (catalog.friends ?? []).filter((f) => f.art !== null);
  if (friends.length === 0) return { ok: false, reason: "no-friend" };

  const fresh = choices.filter((c) => c.spot.id !== options.previousSpotId);
  const { setting, spot } = pick(fresh.length > 0 ? fresh : choices, random);

  const asked = options.friendId ? friends.find((f) => f.id === options.friendId) : undefined;
  const friend = asked ?? friends.find((f) => f.isBuddy) ?? pick(friends, random);
  return { ok: true, setting, friend, spot };
}

/** True when a point in painting coordinates (0..1) lands within the spot's tap radius. */
export function isTapOnSpot(spot: HidingSpot, point: { x: number; y: number }, paintingAspect = DEFAULT_ASPECT): boolean {
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return false;
  const aspect = aspectOf(paintingAspect);
  // The radius is a fraction of the painting's width: scale y so the reach is round.
  const dx = point.x - spot.x;
  const dy = (point.y - spot.y) / aspect;
  return Math.hypot(dx, dy) <= Math.max(spot.tapRadius, MIN_TAP_RADIUS);
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement extends Box {
  tap: Box;
  /** The spot's centre lies inside the frame the child sees (a crop may cut it off). */
  visible: boolean;
}

const DEFAULT_ASPECT = 3 / 2;
const DEPTH_SCALE: Record<HidingArea, number> = { foreground: 0.3, midground: 0.24, background: 0.18 };
const aspectOf = (a: unknown): number => (typeof a === "number" && Number.isFinite(a) && a > 0 ? a : DEFAULT_ASPECT);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Where the peeking part of the buddy and its tap box sit in a viewport (px)
 * that shows the painting covering it, centred (a cover crop). `figure` is the
 * buddy's width and height (any units; only the shape counts) and
 * `paintingAspect` the painting's width over height.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure?: { width: number; height: number } | null,
  paintingAspect: number = DEFAULT_ASPECT,
): SpotPlacement {
  const vw = Math.max(1, Number.isFinite(viewport?.width) ? viewport.width : 1);
  const vh = Math.max(1, Number.isFinite(viewport?.height) ? viewport.height : 1);
  const aspect = aspectOf(paintingAspect);

  // Cover: the painting fills the viewport; the longer side is cropped evenly.
  const paintH = Math.max(vh, vw / aspect);
  const paintW = paintH * aspect;
  const originX = (vw - paintW) / 2;
  const originY = (vh - paintH) / 2;
  const cx = originX + spot.x * paintW;
  const cy = originY + spot.y * paintH;
  const visible = cx >= 0 && cx <= vw && cy >= 0 && cy <= vh;

  // The buddy's whole size follows the frame's short side and the spot's depth;
  // its shape follows the figure. What peeks out is the unhidden share.
  const shape = figure && figure.width > 0 && figure.height > 0 ? figure.width / figure.height : 1;
  const shortSide = Math.min(vw, vh);
  const base = shortSide * DEPTH_SCALE[spot.area ?? "midground"];
  const fullW = shape >= 1 ? base * Math.min(shape, 2) : base * shape;
  const fullH = shape >= 1 ? fullW / shape : base;
  const shown = 1 - clamp(spot.occlusion, MIN_OCCLUSION, MAX_OCCLUSION);
  // Keep a recognizable part: never thinner than a fifth of the base size.
  const width = Math.min(vw, Math.max(fullW, base * 0.2));
  const height = Math.min(vh, Math.max(fullH * Math.max(shown, 0.25), base * 0.2));
  const left = clamp(cx - width / 2, 0, vw - width);
  const top = clamp(cy - height / 2, 0, vh - height);

  // A generous tap box: the radius, at least 16% of the short side, and a finger's width.
  const reach = Math.max(2 * Math.max(spot.tapRadius, MIN_TAP_RADIUS) * paintW, MIN_TAP_BOX * shortSide, 44);
  const tapW = Math.min(vw, reach);
  const tapH = Math.min(vh, reach);
  const mx = left + width / 2;
  const my = top + height / 2;
  return {
    left,
    top,
    width,
    height,
    tap: { left: clamp(mx - tapW / 2, 0, vw - tapW), top: clamp(my - tapH / 2, 0, vh - tapH), width: tapW, height: tapH },
    visible,
  };
}
