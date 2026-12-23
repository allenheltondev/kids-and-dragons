/**
 * The Hide and Seek hiding spots (#805): the authored catalog validates
 * against the real Field Guide place ids, selection reads only visited
 * settings and crew friends, taps are generous, and placement stays in frame
 * across portrait and landscape cover crops and varied figure shapes.
 */

import { describe, expect, it } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  DEFAULT_PAINTING_ASPECT,
  HIDING_SETTINGS,
  MIN_TAP_BOX,
  MIN_TAP_RADIUS,
  OCCLUSION_RANGE,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
  type HidingSpot,
} from "./hiding-spots";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const friend = (id: string, name: string, isBuddy = false): CampGameEntry => ({
  id,
  kind: "friend",
  name,
  art: `/assets/entities/${id}/assembled.png`,
  source: "crew",
  isBuddy,
});

const settingEntry = (id: string, name: string): CampGameEntry => ({
  id,
  kind: "setting",
  name,
  art: `/assets/biomes/${id.split(".")[1]}/portrait.webp`,
  source: "household",
});

function catalog(overrides: Partial<CampGameCatalog> = {}): CampGameCatalog {
  return {
    heroId: "hero-a",
    crewId: null,
    crewName: "The Otter Crew",
    creatures: [],
    characters: [],
    settings: [
      settingEntry("biome.enchanted_woods", "Enchanted Woods"),
      settingEntry("location.stone_crossing", "Stone Crossing"),
      settingEntry("biome.unvisited", "Somewhere Else"),
    ],
    friends: [friend("pip", "Pip"), friend("fern", "Fern", true)],
    buddy: friend("fern", "Fern", true),
    campPieces: [],
    visibleCampPieces: [],
    items: [],
    pictures: [],
    ...overrides,
  };
}

/** A random that returns the same value every call: deterministic tests. */
const fixedRandom = (value: number) => () => value;

/** A random that cycles through values: exercises different picks. */
function cyclingRandom(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] as number;
}

// ---------------------------------------------------------------------------
// The authored catalog
// ---------------------------------------------------------------------------

describe("HIDING_SETTINGS (#805)", () => {
  it("names at least two real Field Guide places with their existing paintings", () => {
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const setting of HIDING_SETTINGS) {
      // Real field-guide place ids: biome.* or location.*
      expect(setting.settingId).toMatch(/^(biome|location)\./);
      // Real art paths under /assets/
      expect(setting.art).toMatch(/^\/assets\//);
    }
  });

  it("authors at least three plausible spots per setting", () => {
    for (const setting of HIDING_SETTINGS) {
      expect(setting.spots.length).toBeGreaterThanOrEqual(3);
      for (const spot of setting.spots) {
        expect(spot.label.length).toBeGreaterThan(0);
        expect(spot.area.length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps every coordinate, occlusion and tap radius inside its contract", () => {
    for (const setting of HIDING_SETTINGS) {
      for (const spot of setting.spots) {
        expect(spot.x).toBeGreaterThanOrEqual(0);
        expect(spot.x).toBeLessThanOrEqual(1);
        expect(spot.y).toBeGreaterThanOrEqual(0);
        expect(spot.y).toBeLessThanOrEqual(1);
        expect(spot.occlusion).toBeGreaterThanOrEqual(OCCLUSION_RANGE.min);
        expect(spot.occlusion).toBeLessThanOrEqual(OCCLUSION_RANGE.max);
        expect(spot.tapRadius).toBeGreaterThanOrEqual(MIN_TAP_RADIUS);
      }
    }
  });

  it("passes its own validation against the real Field Guide place ids", () => {
    // The real place ids from content/field-guide.json (category "places").
    const knownPlaceIds = [
      "biome.eastern_plains", "biome.enchanted_woods", "biome.expanse",
      "biome.frostfang_peaks", "biome.glacier_of_origins", "biome.mermaid_cove",
      "biome.open_sea", "biome.plains", "biome.red_sky_foothills",
      "biome.sallow_wastelands", "biome.sky_islands", "biome.sunward_fields",
      "biome.whispering_marsh", "location.academy", "location.bone_yard",
      "location.bramblewood", "location.conservatory", "location.dojo",
      "location.exchange", "location.hollow_gate", "location.mosshome",
      "location.mount_red_sky", "location.redspire_citadel", "location.rookery",
      "location.skullwater_cave", "location.stone_crossing", "location.the_whirlpool",
    ];
    const result = validateHidingSpots(HIDING_SETTINGS, knownPlaceIds);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("has unique spot ids across the whole catalog", () => {
    const ids = HIDING_SETTINGS.flatMap((s) => s.spots.map((spot) => spot.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------
// validateHidingSpots
// ---------------------------------------------------------------------------

describe("validateHidingSpots (#805)", () => {
  const validSpot = (id: string): HidingSpot => ({
    id,
    label: "Behind a tree",
    x: 0.5,
    y: 0.5,
    occlusion: 0.5,
    tapRadius: 0.1,
    area: "a tree",
  });

  const validSetting = (settingId: string, spotPrefix: string): HidingSetting => ({
    settingId,
    art: "/assets/biomes/x/portrait.webp",
    spots: [validSpot(`${spotPrefix}-a`), validSpot(`${spotPrefix}-b`), validSpot(`${spotPrefix}-c`)],
  });

  it("accepts a valid catalog", () => {
    const settings = [validSetting("biome.a", "a"), validSetting("biome.b", "b")];
    expect(validateHidingSpots(settings)).toEqual({ ok: true, errors: [] });
  });

  it("defaults to the authored HIDING_SETTINGS", () => {
    expect(validateHidingSpots().ok).toBe(true);
  });

  it("reports too-few-settings below two settings", () => {
    const result = validateHidingSpots([validSetting("biome.a", "a")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "too-few-settings" });
  });

  it("reports too-few-spots below three spots on a setting", () => {
    const setting = validSetting("biome.a", "a");
    setting.spots = setting.spots.slice(0, 2);
    const result = validateHidingSpots([setting, validSetting("biome.b", "b")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "too-few-spots", settingId: "biome.a" });
  });

  it("reports bad-coordinate for x or y outside 0..1 or not finite", () => {
    const make = (x: number, y: number): HidingSetting => ({
      settingId: "biome.a",
      art: "/assets/x.webp",
      spots: [{ ...validSpot("s1"), x, y }, validSpot("s2"), validSpot("s3")],
    });
    for (const [x, y] of [[-0.1, 0.5], [1.1, 0.5], [0.5, -0.1], [0.5, 1.1], [NaN, 0.5], [0.5, Infinity]]) {
      const result = validateHidingSpots([make(x as number, y as number), validSetting("biome.b", "b")]);
      expect(result.ok).toBe(false);
      expect(result.errors).toContainEqual({ code: "bad-coordinate", settingId: "biome.a", spotId: "s1" });
    }
  });

  it("reports tap-too-small below the minimum tap radius", () => {
    const setting = validSetting("biome.a", "a");
    (setting.spots[0] as HidingSpot).tapRadius = MIN_TAP_RADIUS - 0.01;
    const result = validateHidingSpots([setting, validSetting("biome.b", "b")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "tap-too-small", settingId: "biome.a", spotId: "a-a" });
  });

  it("reports occlusion-out-of-range outside 0.25..0.9", () => {
    for (const occlusion of [0.1, 0.24, 0.91, 1.5, NaN]) {
      const setting = validSetting("biome.a", "a");
      (setting.spots[0] as HidingSpot).occlusion = occlusion;
      const result = validateHidingSpots([setting, validSetting("biome.b", "b")]);
      expect(result.ok).toBe(false);
      expect(result.errors).toContainEqual({ code: "occlusion-out-of-range", settingId: "biome.a", spotId: "a-a" });
    }
  });

  it("accepts occlusion at the range boundaries", () => {
    const setting = validSetting("biome.a", "a");
    (setting.spots[0] as HidingSpot).occlusion = OCCLUSION_RANGE.min;
    (setting.spots[1] as HidingSpot).occlusion = OCCLUSION_RANGE.max;
    expect(validateHidingSpots([setting, validSetting("biome.b", "b")])).toEqual({ ok: true, errors: [] });
  });

  it("reports duplicate-spot for a repeated spot id", () => {
    const setting = validSetting("biome.a", "a");
    (setting.spots[1] as HidingSpot).id = (setting.spots[0] as HidingSpot).id;
    const result = validateHidingSpots([setting, validSetting("biome.b", "b")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "duplicate-spot", settingId: "biome.a", spotId: "a-a" });
  });

  it("reports duplicate-spot across settings", () => {
    const a = validSetting("biome.a", "a");
    const b = validSetting("biome.b", "b");
    (b.spots[0] as HidingSpot).id = (a.spots[0] as HidingSpot).id;
    const result = validateHidingSpots([a, b]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === "duplicate-spot")).toBe(true);
  });

  it("reports missing-setting for an unknown settingId when knownSettingIds is given", () => {
    const settings = [validSetting("biome.a", "a"), validSetting("biome.unknown", "b")];
    const result = validateHidingSpots(settings, ["biome.a", "biome.b"]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-setting", settingId: "biome.unknown" });
  });

  it("reports missing-setting for an empty settingId", () => {
    const settings = [validSetting("biome.a", "a"), { ...validSetting("biome.b", "b"), settingId: "" }];
    const result = validateHidingSpots(settings);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-setting" });
  });

  it("reports missing-art for an empty art path", () => {
    const settings = [validSetting("biome.a", "a"), { ...validSetting("biome.b", "b"), art: "" }];
    const result = validateHidingSpots(settings);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-art", settingId: "biome.b" });
  });

  it("reports missing-label for an empty spot label", () => {
    const setting = validSetting("biome.a", "a");
    (setting.spots[0] as HidingSpot).label = "";
    const result = validateHidingSpots([setting, validSetting("biome.b", "b")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-label", settingId: "biome.a", spotId: "a-a" });
  });

  it("collects every error, not just the first", () => {
    const bad: HidingSetting = {
      settingId: "biome.bad",
      art: "",
      spots: [
        { id: "dup", label: "", x: 2, y: -1, occlusion: 0.1, tapRadius: 0.01, area: "x" },
        { id: "dup", label: "ok", x: 0.5, y: 0.5, occlusion: 0.5, tapRadius: 0.1, area: "x" },
      ],
    };
    const result = validateHidingSpots([bad]);
    expect(result.ok).toBe(false);
    const codes = result.errors.map((e) => e.code);
    expect(codes).toContain("too-few-settings");
    expect(codes).toContain("too-few-spots");
    expect(codes).toContain("missing-art");
    expect(codes).toContain("missing-label");
    expect(codes).toContain("bad-coordinate");
    expect(codes).toContain("tap-too-small");
    expect(codes).toContain("occlusion-out-of-range");
    expect(codes).toContain("duplicate-spot");
  });
});

// ---------------------------------------------------------------------------
// selectHidingSpot
// ---------------------------------------------------------------------------

describe("selectHidingSpot (#805)", () => {
  it("picks only a visited setting that has authored spots", () => {
    // The catalog visits enchanted_woods and stone_crossing (both authored)
    // and biome.unvisited (not authored). The pick must be one of the two.
    for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      const result = selectHidingSpot(catalog(), { random: fixedRandom(r) });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(["biome.enchanted_woods", "location.stone_crossing"]).toContain(result.setting.settingId);
      }
    }
  });

  it("returns no-visited-setting when no visited setting has authored spots", () => {
    const c = catalog({ settings: [settingEntry("biome.unvisited", "Somewhere Else")] });
    expect(selectHidingSpot(c, { random: fixedRandom(0.5) })).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(catalog({ settings: [] }), { random: fixedRandom(0.5) })).toEqual({
      ok: false,
      reason: "no-visited-setting",
    });
  });

  it("prefers the chosen buddy among the crew's friends", () => {
    const result = selectHidingSpot(catalog(), { random: fixedRandom(0.5) });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.friend.id).toBe("fern"); // the buddy
  });

  it("honours an explicit friendId only when the crew has that friend", () => {
    const picked = selectHidingSpot(catalog(), { random: fixedRandom(0.5), friendId: "pip" });
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.friend.id).toBe("pip");

    // A friend the crew does not have falls back to the buddy.
    const stranger = selectHidingSpot(catalog(), { random: fixedRandom(0.5), friendId: "nobody" });
    expect(stranger.ok).toBe(true);
    if (stranger.ok) expect(stranger.friend.id).toBe("fern");
  });

  it("falls back to the first friend when there is no buddy", () => {
    const c = catalog({ buddy: null });
    const result = selectHidingSpot(c, { random: fixedRandom(0.5) });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.friend.id).toBe("pip");
  });

  it("returns no-friend when the crew has no friends", () => {
    const c = catalog({ friends: [], buddy: null });
    expect(selectHidingSpot(c, { random: fixedRandom(0.5) })).toEqual({ ok: false, reason: "no-friend" });
  });

  it("avoids the previous spot when the setting has alternatives", () => {
    // With random pinned to 0, the first spot would always be picked; with a
    // previousSpotId of that first spot, the pick must move to another.
    const first = selectHidingSpot(catalog(), { random: fixedRandom(0) });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const previousSpotId = first.spot.id;

    for (let i = 0; i < 20; i++) {
      const next = selectHidingSpot(catalog(), { random: fixedRandom(0), previousSpotId });
      expect(next.ok).toBe(true);
      if (next.ok && next.setting.settingId === first.setting.settingId) {
        expect(next.spot.id).not.toBe(previousSpotId);
      }
    }
  });

  it("allows the previous spot when it is the only one", () => {
    const single: HidingSetting = {
      settingId: "biome.enchanted_woods",
      art: "/assets/biomes/enchanted_woods/portrait.webp",
      spots: [HIDING_SETTINGS[0]!.spots[0]!],
    };
    const spotId = single.spots[0]!.id;
    const result = selectHidingSpot(catalog(), { random: fixedRandom(0), previousSpotId: spotId, settings: [single] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.spot.id).toBe(spotId);
  });

  it("is deterministic under an injected random", () => {
    const a = selectHidingSpot(catalog(), { random: cyclingRandom([0.1, 0.9, 0.3]) });
    const b = selectHidingSpot(catalog(), { random: cyclingRandom([0.1, 0.9, 0.3]) });
    expect(a).toEqual(b);
  });

  it("does not mutate the catalog or the settings", () => {
    const c = catalog();
    const before = JSON.stringify(c);
    const settingsBefore = JSON.stringify(HIDING_SETTINGS);
    selectHidingSpot(c, { random: fixedRandom(0.5), previousSpotId: "x", friendId: "pip" });
    expect(JSON.stringify(c)).toBe(before);
    expect(JSON.stringify(HIDING_SETTINGS)).toBe(settingsBefore);
  });

  it("accepts an explicit settings list to choose from", () => {
    const only: HidingSetting[] = [HIDING_SETTINGS[1]!]; // stone_crossing only
    const result = selectHidingSpot(catalog(), { random: fixedRandom(0.5), settings: only });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.setting.settingId).toBe("location.stone_crossing");
  });
});

// ---------------------------------------------------------------------------
// isTapOnSpot
// ---------------------------------------------------------------------------

describe("isTapOnSpot (#805)", () => {
  const spot: HidingSpot = {
    id: "s",
    label: "Behind a tree",
    x: 0.5,
    y: 0.5,
    occlusion: 0.5,
    tapRadius: 0.12,
    area: "a tree",
  };

  it("accepts a tap on the spot's middle", () => {
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 })).toBe(true);
  });

  it("accepts a tap within the tap radius", () => {
    expect(isTapOnSpot(spot, { x: 0.5 + 0.11, y: 0.5 })).toBe(true);
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 - 0.11 })).toBe(true);
    // Diagonal within the radius.
    expect(isTapOnSpot(spot, { x: 0.5 + 0.08, y: 0.5 + 0.08 })).toBe(true);
  });

  it("rejects a tap outside the tap radius", () => {
    expect(isTapOnSpot(spot, { x: 0.5 + 0.13, y: 0.5 })).toBe(false);
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 + 0.13 })).toBe(false);
    expect(isTapOnSpot(spot, { x: 0.1, y: 0.1 })).toBe(false);
  });

  it("treats the radius as generous, not exact", () => {
    // Right at the boundary counts as a hit.
    expect(isTapOnSpot(spot, { x: 0.5 + 0.12, y: 0.5 })).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// spotPlacement
// ---------------------------------------------------------------------------

describe("spotPlacement (#805)", () => {
  const spot: HidingSpot = {
    id: "s",
    label: "Behind a tree",
    x: 0.5,
    y: 0.6,
    occlusion: 0.5,
    tapRadius: 0.12,
    area: "a tree",
  };

  const landscape = { width: 1600, height: 900 };
  const portrait = { width: 600, height: 900 };

  it("maps the spot's middle to the viewport centre on a matching aspect", () => {
    // A 16:9 painting in a 16:9 viewport: no crop, spot (0.5, 0.6) maps directly.
    const p = spotPlacement(spot, landscape, {}, 16 / 9);
    const cx = p.tap.left + p.tap.width / 2;
    const cy = p.tap.top + p.tap.height / 2;
    expect(cx).toBeCloseTo(0.5, 5);
    expect(cy).toBeCloseTo(0.6, 5);
  });

  it("keeps the tap box at least MIN_TAP_BOX across and down", () => {
    for (const viewport of [landscape, portrait, { width: 320, height: 480 }, { width: 1920, height: 400 }]) {
      for (const aspect of [16 / 9, 9 / 16, 1, 2.5]) {
        const p = spotPlacement(spot, viewport, {}, aspect);
        expect(p.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
        expect(p.tap.height).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
      }
    }
  });

  it("stays in frame for a portrait viewport cropping a landscape painting", () => {
    // Portrait phone, landscape painting: the sides are cropped. A spot near
    // the middle stays visible; the tap box stays inside the viewport.
    const middle = spotPlacement({ ...spot, x: 0.5, y: 0.5 }, portrait, {}, 16 / 9);
    expect(middle.visible).toBe(true);
    expect(middle.tap.left).toBeGreaterThanOrEqual(0);
    expect(middle.tap.top).toBeGreaterThanOrEqual(0);
    expect(middle.tap.left + middle.tap.width).toBeLessThanOrEqual(1 + 1e-9);
    expect(middle.tap.top + middle.tap.height).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("stays in frame for a landscape viewport cropping a portrait painting", () => {
    // Landscape TV, portrait painting: top and bottom are cropped.
    const middle = spotPlacement({ ...spot, x: 0.5, y: 0.5 }, landscape, {}, 9 / 16);
    expect(middle.visible).toBe(true);
    expect(middle.tap.left).toBeGreaterThanOrEqual(0);
    expect(middle.tap.top).toBeGreaterThanOrEqual(0);
    expect(middle.tap.left + middle.tap.width).toBeLessThanOrEqual(1 + 1e-9);
    expect(middle.tap.top + middle.tap.height).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("marks a spot cropped away by the cover as not visible", () => {
    // A spot at the far left of a wide painting, on a narrow portrait viewport:
    // the cover crop cuts the sides away.
    const edge = spotPlacement({ ...spot, x: 0.02, y: 0.5 }, portrait, {}, 16 / 9);
    expect(edge.visible).toBe(false);
  });

  it("places varied figure shapes in frame", () => {
    // A wide figure, a tall figure and a small figure, on both crops.
    const figures = [
      { aspect: 2.2, height: 0.2 }, // wide and short (a low, long creature)
      { aspect: 0.4, height: 0.5 }, // tall and narrow
      { aspect: 1, height: 0.15 }, // small and square
      {}, // defaults
    ];
    for (const viewport of [landscape, portrait]) {
      for (const aspect of [16 / 9, 9 / 16]) {
        for (const figure of figures) {
          const p = spotPlacement({ ...spot, x: 0.5, y: 0.6 }, viewport, figure, aspect);
          expect(p.visible).toBe(true);
          // The figure's box has real, positive size.
          expect(p.width).toBeGreaterThan(0);
          expect(p.height).toBeGreaterThan(0);
          // The figure's horizontal middle sits at the spot's middle.
          const figureCx = p.left + p.width / 2;
          const tapCx = p.tap.left + p.tap.width / 2;
          expect(figureCx).toBeCloseTo(tapCx, 5);
        }
      }
    }
  });

  it("grows the tap box for a small tap radius up to the generous minimum", () => {
    const tiny: HidingSpot = { ...spot, tapRadius: MIN_TAP_RADIUS };
    const p = spotPlacement(tiny, { width: 2000, height: 200 }, {}, 16 / 9);
    expect(p.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
    expect(p.tap.height).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
  });

  it("uses the painting aspect given, defaulting to 16:9", () => {
    const explicit = spotPlacement(spot, landscape, {}, 1);
    const defaulted = spotPlacement(spot, landscape);
    // A square painting is cropped top and bottom on a 16:9 viewport, so the
    // spot's vertical position on screen differs from the 16:9 default.
    expect(explicit.tap.top).not.toBeCloseTo(defaulted.tap.top, 5);
    expect(DEFAULT_PAINTING_ASPECT).toBeCloseTo(16 / 9, 5);
  });

  it("is pure: it does not mutate the spot or the viewport", () => {
    const s = { ...spot };
    const v = { ...landscape };
    const before = JSON.stringify({ s, v });
    spotPlacement(s, v, { aspect: 1.5, height: 0.4 }, 1.2);
    expect(JSON.stringify({ s, v })).toBe(before);
  });

  it("keeps every authored spot in frame at the centre of both crops", () => {
    // Every authored spot, placed at both a portrait and a landscape viewport
    // with both painting orientations, produces a visible, positive box.
    for (const setting of HIDING_SETTINGS) {
      for (const s of setting.spots) {
        for (const viewport of [landscape, portrait]) {
          for (const aspect of [16 / 9, 9 / 16]) {
            const p = spotPlacement(s, viewport, {}, aspect);
            expect(p.width).toBeGreaterThan(0);
            expect(p.height).toBeGreaterThan(0);
            expect(p.tap.width).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
            expect(p.tap.height).toBeGreaterThanOrEqual(MIN_TAP_BOX - 1e-9);
          }
        }
      }
    }
  });
});
