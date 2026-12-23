/**
 * Hide and Seek: where a friend can hide (#805, epic #801, on the catalog of #802).
 *
 * Each authored setting is an existing painted Field Guide place. A spot is
 * placed relative to the painting (`x`, `y` are fractions of its width and
 * height, 0 to 1) and hides part of the friend (`occlusion`, the fraction
 * covered), so a recognizable part always peeks out. `tapRadius` is a fraction
 * of the painting's width and is deliberately generous for small fingers.
 *
 * Everything here is pure: no fetch, no writes, and the catalog is never
 * mutated. Only settings the household has visited (the catalog's `settings`)
 * and friends of the selected crew are ever chosen.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export interface HidingSpot {
  id: string;
  label: string;
  /** Horizontal centre, fraction of the painting's width. */
  x: number;
  /** Vertical centre, fraction of the painting's height. */
  y: number;
  /** Fraction of the friend the spot covers; the rest peeks out. */
  occlusion: number;
  /** Tap radius as a fraction of the painting's width. */
  tapRadius: number;
  /** Which part of the painting the spot sits in. */
  area: string;
}

export interface HidingSetting {
  /** Field Guide place id, as found in the saved adventure book. */
  settingId: string;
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
      { id: "woods-old-trunk", label: "Behind the old trunk", x: 0.22, y: 0.62, occlusion: 0.6, tapRadius: 0.12, area: "left" },
      { id: "woods-fern-patch", label: "In the ferns", x: 0.5, y: 0.82, occlusion: 0.7, tapRadius: 0.12, area: "foreground" },
      { id: "woods-mossy-rock", label: "Beside the mossy rock", x: 0.78, y: 0.7, occlusion: 0.5, tapRadius: 0.11, area: "right" },
    ],
  },
  {
    settingId: "biome.whispering_marsh",
    art: "/assets/biomes/whispering_marsh/portrait.webp",
    spots: [
      { id: "marsh-reeds", label: "Among the reeds", x: 0.2, y: 0.7, occlusion: 0.65, tapRadius: 0.12, area: "left" },
      { id: "marsh-lily-pads", label: "Under the lily pads", x: 0.55, y: 0.78, occlusion: 0.55, tapRadius: 0.11, area: "foreground" },
      { id: "marsh-dead-tree", label: "Behind the dead tree", x: 0.8, y: 0.55, occlusion: 0.6, tapRadius: 0.12, area: "right" },
    ],
  },
  {
    settingId: "biome.plains",
    art: "/assets/biomes/plains/portrait.webp",
    spots: [
      { id: "plains-tall-grass", label: "In the tall grass", x: 0.25, y: 0.8, occlusion: 0.7, tapRadius: 0.12, area: "foreground" },
      { id: "plains-haystack", label: "Behind the haystack", x: 0.6, y: 0.6, occlusion: 0.55, tapRadius: 0.12, area: "middle" },
      { id: "plains-boulder", label: "Beside the boulder", x: 0.85, y: 0.72, occlusion: 0.5, tapRadius: 0.11, area: "right" },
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

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const unit = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

export function validateHidingSpots(
  settings: readonly HidingSetting[] = HIDING_SETTINGS,
  knownSettingIds?: Iterable<string>,
): { ok: boolean; errors: HidingSpotError[] } {
  const errors: HidingSpotError[] = [];
  const list = Array.isArray(settings) ? settings : [];
  const known = knownSettingIds ? new Set(knownSettingIds) : null;
  if (list.length < 2) errors.push({ code: "too-few-settings" });
  const seen = new Set<string>();
  for (const setting of list) {
    const settingId = setting && text(setting.settingId) ? setting.settingId : undefined;
    const at = settingId === undefined ? {} : { settingId };
    if (settingId === undefined || (known && !known.has(settingId))) errors.push({ code: "missing-setting", ...at });
    if (!setting || !text(setting.art)) errors.push({ code: "missing-art", ...at });
    const spots = setting && Array.isArray(setting.spots) ? setting.spots : [];
    if (spots.length < 3) errors.push({ code: "too-few-spots", ...at });
    for (const spot of spots) {
      const spotId = spot && text(spot.id) ? spot.id : undefined;
      const where = { ...at, ...(spotId === undefined ? {} : { spotId }) };
      if (spotId !== undefined) {
        if (seen.has(spotId)) errors.push({ code: "duplicate-spot", ...where });
        seen.add(spotId);
      }
      if (!spot || !text(spot.label)) errors.push({ code: "missing-label", ...where });
      if (!spot || !unit(spot.x) || !unit(spot.y)) errors.push({ code: "bad-coordinate", ...where });
      if (!spot || typeof spot.tapRadius !== "number" || !(spot.tapRadius >= MIN_TAP_RADIUS) || spot.tapRadius > 1) {
        errors.push({ code: "tap-too-small", ...where });
      }
      if (
        !spot ||
        typeof spot.occlusion !== "number" ||
        !(spot.occlusion >= MIN_OCCLUSION && spot.occlusion <= MAX_OCCLUSION)
      ) {
        errors.push({ code: "occlusion-out-of-range", ...where });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface HidingSelectionOptions {
  /** Returns [0, 1); injected for deterministic play and tests. */
  random?: () => number;
  /** The spot of the last round, avoided when another exists. */
  previousSpotId?: string | null;
  /** A friend to hide, honoured only when the selected crew has them. */
  friendId?: string | null;
  /** Authored settings; defaults to `HIDING_SETTINGS`. */
  settings?: readonly HidingSetting[];
}

export type HidingSelection =
  | { ok: true; setting: HidingSetting; friend: CampGameEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };

function usableSpot(spot: HidingSpot): boolean {
  return (
    !!spot &&
    text(spot.id) &&
    text(spot.label) &&
    unit(spot.x) &&
    unit(spot.y) &&
    spot.tapRadius >= MIN_TAP_RADIUS &&
    spot.occlusion >= MIN_OCCLUSION &&
    spot.occlusion <= MAX_OCCLUSION
  );
}

export function selectHidingSpot(
  catalog: CampGameCatalog,
  options: HidingSelectionOptions = {},
): HidingSelection {
  const random = options.random ?? Math.random;
  const pick = (n: number): number => {
    const r = random();
    return Math.min(n - 1, Math.max(0, Math.floor(Number.isFinite(r) ? r * n : 0)));
  };

  const visited = new Set((catalog?.settings ?? []).map((s) => s.id));
  const pool: { setting: HidingSetting; spot: HidingSpot }[] = [];
  for (const setting of options.settings ?? HIDING_SETTINGS) {
    if (!setting || !text(setting.settingId) || !text(setting.art) || !visited.has(setting.settingId)) continue;
    for (const spot of Array.isArray(setting.spots) ? setting.spots : []) {
      if (usableSpot(spot)) pool.push({ setting, spot });
    }
  }
  if (pool.length === 0) return { ok: false, reason: "no-visited-setting" };

  const friends = (catalog.friends ?? []).filter((f) => f.art !== null);
  if (friends.length === 0) return { ok: false, reason: "no-friend" };
  const friend =
    (options.friendId ? friends.find((f) => f.id === options.friendId) : undefined) ??
    friends.find((f) => f.isBuddy) ??
    friends[pick(friends.length)]!;

  const fresh = pool.filter((p) => p.spot.id !== options.previousSpotId);
  const choices = fresh.length > 0 ? fresh : pool;
  const chosen = choices[pick(choices.length)]!;
  return { ok: true, setting: chosen.setting, friend, spot: chosen.spot };
}

/** A tap at (x, y), fractions of the painting, lands on the spot's generous round target. */
export function isTapOnSpot(spot: HidingSpot, tap: { x: number; y: number }): boolean {
  if (!spot || !tap || !Number.isFinite(tap.x) || !Number.isFinite(tap.y)) return false;
  return Math.hypot(tap.x - spot.x, tap.y - spot.y) <= Math.max(spot.tapRadius, MIN_TAP_RADIUS);
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface HidingPlacement extends Box {
  tap: Box;
  /** The spot's centre is inside the visible frame after the cover crop. */
  visible: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Where a friend and the tap target sit in the viewport, as fractions of it.
 * The painting covers the viewport (cropped, never letterboxed), so a portrait
 * phone and a landscape TV show different parts of it. `figure` is the
 * friend's width and height (only the shape matters); `paintingAspect` is the
 * painting's width over height.
 */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure: { width: number; height: number } = { width: 1, height: 1 },
  paintingAspect = 1,
): HidingPlacement {
  const vw = viewport && viewport.width > 0 && Number.isFinite(viewport.width) ? viewport.width : 1;
  const vh = viewport && viewport.height > 0 && Number.isFinite(viewport.height) ? viewport.height : 1;
  const aspect = Number.isFinite(paintingAspect) && paintingAspect > 0 ? paintingAspect : 1;

  // Cover: scale the painting until it fills both axes.
  const scale = Math.max(vw, vh * aspect);
  const pw = scale;
  const ph = scale / aspect;
  const cx = (vw - pw) / 2 + clamp(Number(spot.x) || 0, 0, 1) * pw;
  const cy = (vh - ph) / 2 + clamp(Number(spot.y) || 0, 0, 1) * ph;
  const visible = cx >= 0 && cx <= vw && cy >= 0 && cy <= vh;

  // The friend's box: a fifth of the short side, in the figure's own shape.
  const shape =
    figure && figure.width > 0 && figure.height > 0 && Number.isFinite(figure.width / figure.height)
      ? figure.width / figure.height
      : 1;
  const base = 0.22 * Math.min(vw, vh);
  const fw = Math.min(base * Math.sqrt(shape), vw * 0.9);
  const fh = Math.min(base / Math.sqrt(shape), vh * 0.9);
  const fit = (centre: number, size: number, extent: number): number => clamp(centre - size / 2, 0, extent - size);

  const radius = Math.max(Number(spot.tapRadius) || 0, MIN_TAP_RADIUS) * pw;
  const tw = Math.min(vw, Math.max(2 * radius, MIN_TAP_BOX * vw));
  const th = Math.min(vh, Math.max(2 * radius, MIN_TAP_BOX * vh));

  return {
    left: fit(cx, fw, vw) / vw,
    top: fit(cy, fh, vh) / vh,
    width: fw / vw,
    height: fh / vh,
    tap: { left: fit(cx, tw, vw) / vw, top: fit(cy, th, vh) / vh, width: tw / vw, height: th / vh },
    visible,
  };
}
