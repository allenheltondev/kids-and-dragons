/** Hide and Seek hiding spots (#805): authored spots in visited paintings.
 * Coordinates are relative to the painting (0..1). Pure; no writes. */
export interface CatalogEntry { id: string; name: string; art: string | null }
export interface GameCatalog { creatures?: CatalogEntry[]; settings?: CatalogEntry[]; friends?: CatalogEntry[]; campPieces?: CatalogEntry[]; pictures?: CatalogEntry[]; buddy?: CatalogEntry | null }
export interface HidingSpot {
  id: string; label: string; x: number; y: number;
  /** Fraction of the figure hidden by the painting (0..1); some must peek out. */
  occlusion: number;
  /** Generous tap radius, relative to painting width. */
  tapRadius: number;
  area: string;
}
export interface HidingSetting { settingId: string; art: string; spots: HidingSpot[] }
export const HIDING_SETTINGS: HidingSetting[] = [
  { settingId: "biome.enchanted_woods", art: "/assets/biomes/enchanted_woods/portrait.webp", spots: [
    { id: "woods-hollow-tree", label: "the hollow tree", x: 0.22, y: 0.58, occlusion: 0.55, tapRadius: 0.14, area: "on the left, by the trees" },
    { id: "woods-mushroom-ring", label: "the mushroom ring", x: 0.55, y: 0.78, occlusion: 0.45, tapRadius: 0.15, area: "down low, in the middle" },
    { id: "woods-fern-bank", label: "the fern bank", x: 0.82, y: 0.62, occlusion: 0.6, tapRadius: 0.14, area: "on the right, by the ferns" },
  ]},
  { settingId: "biome.sunward_fields", art: "/assets/biomes/sunward_fields/portrait.webp", spots: [
    { id: "fields-hay-cart", label: "the hay cart", x: 0.28, y: 0.66, occlusion: 0.5, tapRadius: 0.15, area: "on the left, by the cart" },
    { id: "fields-sunflower-row", label: "the sunflower row", x: 0.58, y: 0.52, occlusion: 0.65, tapRadius: 0.14, area: "in the middle, among the flowers" },
    { id: "fields-old-fence", label: "the old fence", x: 0.85, y: 0.72, occlusion: 0.4, tapRadius: 0.14, area: "on the right, by the fence" },
  ]},
  { settingId: "location.bramblewood", art: "/assets/biomes/enchanted_woods/portrait.webp", spots: [
    { id: "bramble-arch", label: "the bramble arch", x: 0.35, y: 0.45, occlusion: 0.55, tapRadius: 0.14, area: "up high, in the middle" },
    { id: "bramble-berry-bush", label: "the berry bush", x: 0.68, y: 0.7, occlusion: 0.5, tapRadius: 0.15, area: "down low, on the right" },
    { id: "bramble-fallen-log", label: "the fallen log", x: 0.18, y: 0.8, occlusion: 0.45, tapRadius: 0.14, area: "down low, on the left" },
  ]},
];
export interface SpotValidation { ok: boolean; errors: { code: string; spotId?: string; settingId?: string }[] }
export function validateHidingSpots(settings: HidingSetting[] = HIDING_SETTINGS, knownSettingIds?: string[]): SpotValidation {
  const errors: SpotValidation["errors"] = [];
  if (!Array.isArray(settings) || settings.length < 2) errors.push({ code: "too-few-settings" });
  const seen = new Set<string>();
  for (const s of settings ?? []) {
    if (knownSettingIds && !knownSettingIds.includes(s.settingId)) errors.push({ code: "missing-setting", settingId: s.settingId });
    if (!s.art) errors.push({ code: "missing-art", settingId: s.settingId });
    if (!Array.isArray(s.spots) || s.spots.length < 3) errors.push({ code: "too-few-spots", settingId: s.settingId });
    for (const spot of s.spots ?? []) {
      if (seen.has(spot.id)) errors.push({ code: "duplicate-spot", spotId: spot.id });
      seen.add(spot.id);
      if (!(spot.x >= 0 && spot.x <= 1 && spot.y >= 0 && spot.y <= 1)) errors.push({ code: "bad-coordinate", spotId: spot.id });
      if (!(spot.occlusion >= 0.25 && spot.occlusion <= 0.9)) errors.push({ code: "occlusion-out-of-range", spotId: spot.id });
      if (!(spot.tapRadius >= 0.08)) errors.push({ code: "tap-too-small", spotId: spot.id });
      if (!spot.label || !spot.area) errors.push({ code: "missing-label", spotId: spot.id });
    }
  }
  return { ok: errors.length === 0, errors };
}
export type SelectSpotResult =
  | { ok: true; setting: CatalogEntry; friend: CatalogEntry; spot: HidingSpot }
  | { ok: false; reason: "no-visited-setting" | "no-friend" };
export function selectHidingSpot(
  catalog: GameCatalog = {},
  options: { random?: () => number; previousSpotId?: string | null; friendId?: string; settings?: HidingSetting[] } = {},
): SelectSpotResult {
  const authored = options.settings ?? HIDING_SETTINGS;
  const visited = (catalog.settings ?? []).filter((s) => authored.some((a) => a.settingId === s.id));
  if (visited.length === 0) return { ok: false, reason: "no-visited-setting" };
  const friends = catalog.friends ?? [];
  const friend = (options.friendId ? friends.find((f) => f.id === options.friendId) : undefined)
    ?? (catalog.buddy ? friends.find((f) => f.id === catalog.buddy!.id) : undefined)
    ?? friends[0];
  if (!friend) return { ok: false, reason: "no-friend" };
  const random = options.random ?? Math.random;
  const candidates: { setting: CatalogEntry; spot: HidingSpot }[] = [];
  for (const setting of visited)
    for (const spot of authored.find((a) => a.settingId === setting.id)!.spots) candidates.push({ setting, spot });
  const fresh = candidates.filter((c) => c.spot.id !== options.previousSpotId);
  const pool = fresh.length > 0 ? fresh : candidates;
  const pick = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return { ok: true, setting: pick!.setting, friend, spot: pick!.spot };
}
export function isTapOnSpot(spot: HidingSpot, tap: { x: number; y: number }): boolean {
  const dx = tap.x - spot.x, dy = tap.y - spot.y;
  return Math.hypot(dx, dy) <= Math.max(spot.tapRadius, 0.08);
}
/** Place the peeking figure + generous tap box in viewport-relative coords,
 * for a painting shown cover-cropped (portrait or landscape). */
export function spotPlacement(
  spot: HidingSpot,
  viewport: { width: number; height: number },
  figure: { width: number; height: number } = { width: 0.18, height: 0.24 },
  paintingAspect = 16 / 9,
): { left: number; top: number; width: number; height: number; tap: { left: number; top: number; width: number; height: number }; visible: boolean } {
  const viewAspect = viewport.width / Math.max(1, viewport.height);
  let cropLeft = 0, cropTop = 0, visibleW = 1, visibleH = 1;
  if (viewAspect < paintingAspect) { visibleW = viewAspect / paintingAspect; cropLeft = (1 - visibleW) / 2; }
  else { visibleH = paintingAspect / viewAspect; cropTop = (1 - visibleH) / 2; }
  const cx = (spot.x - cropLeft) / visibleW, cy = (spot.y - cropTop) / visibleH;
  const visible = cx >= 0 && cx <= 1 && cy >= 0 && cy <= 1;
  const w = figure.width, h = figure.height;
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(0, max));
  const tapW = Math.max(0.16, spot.tapRadius * 2), tapH = Math.max(0.16, spot.tapRadius * 2);
  return {
    left: clamp(cx - w / 2, 1 - w), top: clamp(cy - h * (1 - spot.occlusion), 1 - h), width: w, height: h,
    tap: { left: clamp(cx - tapW / 2, 1 - tapW), top: clamp(cy - tapH / 2, 1 - tapH), width: tapW, height: tapH },
    visible,
  };
}
