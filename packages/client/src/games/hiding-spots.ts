/**
 * Hide and Seek hiding spots (#805, epic #801).
 *
 * Each spot is authored against the painted setting itself: `x` and `y` are
 * fractions (0..1) of the painting's width and height, where the peeking part
 * of the buddy shows. `occlusion` is the share of the figure the scenery
 * covers (0.25..0.9), so a recognizable part always peeks out. `tapRadius` is
 * a fraction of the painting's shorter side and is kept generous for small
 * fingers.
 *
 * Everything here is pure: no fetch, no writes, and the catalog passed in is
 * never mutated.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export interface HidingSpot {
  id: string;
  label: string;
  /** Horizontal centre of the peeking part, 0..1 of the painting's width. */
  x: number;
  /** Vertical centre of the peeking part, 0..1 of the painting's height. */
  y: number;
  /** Share of the figure the scenery hides, 0.25..0.9. */
  occlusion: number;
  /** Tap radius as a fraction of the painting's shorter side, at least 0.08. */
  tapRadius: number;
  /** Which part of the painting the spot sits in. */
  area: string;
}

export interface HidingSetting {
  /** A Field Guide place id. */
  settingId: string;
  /** The painting, site-absolute. */
  art: string;
  spots: HidingSpot[];
}

export const MIN_TAP_RADIUS = 0.08;
export const MIN_OCCLUSION = 0.25;
export const MAX_OCCLUSION = 0.9;
export const MIN_TAP_BOX = 0.16;

export const HIDING_SETTINGS: HidingSetting[] = [
  {
    settingId: "biome.enchanted_woods",
    art: "/assets/biomes/enchanted_woods/portrait.webp",
    spots: [
      { id: "woods-oak", label: "Behind the big oak", x: 0.22, y: 0.62, occlusion: 0.7, tapRadius: 0.12, area: "left trees" },
      { id: "woods-ferns", label: "In the tall ferns", x: 0.5, y: 0.82, occlusion: 0.6, tapRadius: 0.12, area: "foreground" },
      { id: "woods-stump", label: "Behind the mossy stump", x: 0.78, y: 0.7, occlusion: 0.55, tapRadius: 0.11, area: "right clearing" },
    ],
  },
  {
    settingId: "biome.mermaid_cove",
    art: "/assets/biomes/mermaid_cove/portrait.webp",
    spots: [
      { id: "cove-rock", label: "Behind the sea rock", x: 0.25, y: 0.66, occlusion: 0.7, tapRadius: 0.12, area: "left shore" },
      { id: "cove-shells", label: "Beside the shell pile", x: 0.55, y: 0.85, occlusion: 0.5, tapRadius: 0.11, area: "foreground" },
      { id: "cove-reeds", label: "In the sea reeds", x: 0.8, y: 0.6, occlusion: 0.65, tapRadius: 0.12, area: "right shallows" },
    ],
  },
  {
    settingId: "biome.plains",
    art: "/assets/biomes/plains/portrait.webp",
    spots: [
      { id: "plains-grass", label: "In the long grass", x: 0.3, y: 0.78, occlusion: 0.6, tapRadius: 0.12, area: "foreground" },
      { id: "plains-boulder", label: "Behind the boulder", x: 0.68, y: 0.64, occlusion: 0.7, tapRadius: 0.12, area: "middle ground" },
      { id: "plains-fence", label: "Behind the old fence", x: 0.88, y: 0.55, occlusion: 0.5, tapRadius: 0.1, area: "far right" },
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

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Checks authored spots; `knownSettingIds` (Field Guide place ids) catches dangling references. */
export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string> | null,
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const list = Array.isArray(settings) ? settings.filter((s: HidingSetting) => s && typeof s === "object") : [];
  const known = knownSettingIds ? new Set(knownSettingIds) : null;
  if (list.length < 2) errors.push({ code: "too-few-settings" });
  const seen = new Set<string>();
  for (const setting of list) {
    const settingId = isText(setting.settingId) ? setting.settingId : undefined;
    const at = settingId === undefined ? {} : { settingId };
    if (settingId === undefined || (known && !known.has(settingId))) errors.push({ code: "missing-setting", ...at });
    if (!isText(setting.art)) errors.push({ code: "missing-art", ...at });
    const spots = Array.isArray(setting.spots) ? setting.spots.filter((s: HidingSpot) => s && typeof s === "object") : [];
    if (spots.length < 3) errors.push({ code: "too-few-spots", ...at });
    for (const spot of spots) {
      const spotId = isText(spot.id) ? spot.id : undefined;
      const where = { ...at, ...(spotId === undefined ? {} : { spotId }) };
      if (spotId !== undefined) {
        if (seen.has(spotId)) errors.push({ code: "duplicate-spot", ...where });
        seen.add(spotId);
      }
      if (!isText(spot.label)) errors.push({ code: "missing-label", ...where });
      if (!isNum(spot.x) || !isNum(spot.y) || spot.x < 0 || spot.x > 1 || spot.y < 0 || spot.y > 1) {
        errors.push({ code: "bad-coordinate", ...where });
      }
      if (!isNum(spot.tapRadius) || spot.tapRadius < MIN_TAP_RADIUS) errors.push({ code: "tap-too-small", ...where });
      if (!isNum(spot.occlusion) || spot.occlusion < MIN_OCCLUSION || spot.occlusion > MAX_OCCLUSION) {
        errors.push({ code: "occlusion-out-of-range", ...where });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface SelectHidingSpotOptions {
  /** Returns [0,1); defaults to Math.random. */
  random?: () => number;
  /** The spot used last round; avoided when another exists. */
  previousSpotId?: string | null;
  /** A specific friend to hide, honoured only when in the selected crew. */
  friendId?: string | null;
  /** Authored settings; defaults to HIDING_SETTINGS. */
  settings?: readonly HidingSetting[];
}

export type HidingSelection =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

function pick<T>(items: readonly T[], random: () => number): T {
  const r = random();
  const n = isNum(r) ? Math.min(Math.max(r, 0), 0.999999999) : 0;
  return items[Math.floor(n * items.length)] as T;
}

/** Picks a visited setting's spot and a crew friend to hide there. */
export function selectHidingSpot(
  catalog: Pick<CampGameCatalog, "settings" | "friends" | "buddy">,
  options: SelectHidingSpotOptions = {},
): HidingSelection {
  const random = options.random ?? Math.random;
  const authored = options.settings ?? HIDING_SETTINGS;
  const visited = new Set((catalog?.settings ?? []).map((s) => s.id));
  const options_: { setting: HidingSetting; spot: HidingSpot }[] = [];
  for (const setting of authored) {
    if (!visited.has(setting.settingId) || !isText(setting.art)) continue;
    for (const spot of setting.spots ?? []) options_.push({ setting, spot });
  }
  if (options_.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = catalog?.friends ?? [];
  if (friends.length === 0) return { ok: false, reason: "no-friend" };
  const asked = options.friendId ? friends.find((f) => f.id === options.friendId) : undefined;
  const buddy = catalog.buddy ? friends.find((f) => f.id === catalog.buddy?.id) : undefined;
  const friend = asked ?? buddy ?? friends.find((f) => f.isBuddy) ?? pick(friends, random);

  const fresh = options_.filter((o) => o.spot.id !== options.previousSpotId);
  const chosen = pick(fresh.length > 0 ? fresh : options_, random);
  return { ok: true, setting: chosen.setting, friend, spot: chosen.spot };
}

/** Is a tap at painting-relative (x, y) on the spot? The radius is never below the minimum. */
export function isTapOnSpot(spot: Pick<HidingSpot, "x" | "y" | "tapRadius">, point: { x: number; y: number }): boolean {
  if (!isNum(point?.x) || !isNum(point?.y)) return false;
  const radius = Math.max(isNum(spot.tapRadius) ? spot.tapRadius : 0, MIN_TAP_RADIUS);
  return Math.hypot(point.x - spot.x, point.y - spot.y) <= radius;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotPlacement extends Box {
  tap: Box;
  /** The spot lies inside the cropped view; when false the box is pinned to the nearest edge. */
  visible: boolean;
}

export interface FigureShape {
  /** Width over height of the figure; default 1. */
  aspect?: number;
  width?: number;
  height?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Figure height as a share of the viewport's shorter side before occlusion. */
const FIGURE_SIZE = 0.3;

/**
 * Where the peeking part and its tap box land in a viewport, as fractions of
 * the viewport's width and height. The painting is drawn as `cover`: scaled
 * to fill and centered, so portrait and landscape crops cut different edges.
 * The peeking box shows the un-hidden share of the figure and always stays
 * in frame; the tap box is at least 0.16 of the viewport on each side.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure?: FigureShape | null,
  paintingAspect = 1.5,
): SpotPlacement {
  const vw = isNum(viewport?.width) && viewport.width > 0 ? viewport.width : 1;
  const vh = isNum(viewport?.height) && viewport.height > 0 ? viewport.height : 1;
  const pa = isNum(paintingAspect) && paintingAspect > 0 ? paintingAspect : 1.5;
  let fa = 1;
  if (figure) {
    if (isNum(figure.aspect) && figure.aspect > 0) fa = figure.aspect;
    else if (isNum(figure.width) && isNum(figure.height) && figure.width > 0 && figure.height > 0) {
      fa = figure.width / figure.height;
    }
  }
  fa = clamp(fa, 0.25, 4);

  // Cover crop: painting is pa wide by 1 tall in its own units.
  const scale = Math.max(vw / pa, vh);
  const px = (vw - pa * scale) / 2 + clamp(spot.x, 0, 1) * pa * scale;
  const py = (vh - scale) / 2 + clamp(spot.y, 0, 1) * scale;
  const visible = px >= 0 && px <= vw && py >= 0 && py <= vh;

  const short = Math.min(vw, vh);
  const occlusion = clamp(isNum(spot.occlusion) ? spot.occlusion : 0.5, MIN_OCCLUSION, MAX_OCCLUSION);
  // Figure's full size, then the part left showing.
  let fullH = FIGURE_SIZE * short;
  let fullW = fullH * fa;
  const maxW = vw * 0.6;
  if (fullW > maxW) {
    fullH *= maxW / fullW;
    fullW = maxW;
  }
  const w = fullW;
  const h = fullH * (1 - occlusion);
  const left = clamp(px - w / 2, 0, Math.max(vw - w, 0));
  const top = clamp(py - h / 2, 0, Math.max(vh - h, 0));

  const radius = Math.max(isNum(spot.tapRadius) ? spot.tapRadius : 0, MIN_TAP_RADIUS) * Math.min(pa * scale, scale);
  const tw = Math.min(Math.max(radius * 2, MIN_TAP_BOX * vw), vw);
  const th = Math.min(Math.max(radius * 2, MIN_TAP_BOX * vh), vh);
  const tleft = clamp(px - tw / 2, 0, vw - tw);
  const ttop = clamp(py - th / 2, 0, vh - th);

  return {
    left: left / vw,
    top: top / vh,
    width: w / vw,
    height: h / vh,
    tap: { left: tleft / vw, top: ttop / vh, width: tw / vw, height: th / vh },
    visible,
  };
}
