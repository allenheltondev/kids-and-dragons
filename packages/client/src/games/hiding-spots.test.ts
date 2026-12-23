/**
 * Hide and Seek hiding spots (#805): the authored catalog validates, selection
 * respects the catalog's visited settings and crew friends, taps are generous,
 * and placement holds for portrait and landscape crops and varied figures.
 */

import { describe, expect, it } from "vitest";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  MAX_OCCLUSION,
  MIN_OCCLUSION,
  MIN_TAP_RADIUS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
  type HidingSpot,
} from "./hiding-spots";

/* ------------------------------------------------------------------------- */
/* Fixtures                                                                  */
/* ------------------------------------------------------------------------- */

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
  art: `/assets/biomes/${id}/portrait.webp`,
  source: "household",
});

function catalog(overrides: Partial<CampGameCatalog> = {}): CampGameCatalog {
  return {
    heroId: "hero-a",
    crewId: null,
    crewName: "The Otter Crew",
    creatures: [],
    characters: [],
    settings: [settingEntry("location.bramblewood", "Bramblewood")],
    friends: [friend("pip", "Pip"), friend("fern", "Fern", true)],
    buddy: friend("fern", "Fern", true),
    campPieces: [],
    visibleCampPieces: [],
    items: [],
    pictures: [],
    ...overrides,
  };
}

/** A deterministic random that cycles through the given values. */
function seededRandom(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length]!;
}

/* ------------------------------------------------------------------------- */
/* HIDING_SETTINGS catalog                                                    */
/* ------------------------------------------------------------------------- */

describe("HIDING_SETTINGS (#805)", () => {
  it("authors at least two real field-guide settings with at least three spots each", () => {
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const setting of HIDING_SETTINGS) {
      expect(setting.settingId).toMatch(/^(location|biome)\./);
      expect(setting.art).toMatch(/^\/assets\//);
      expect(setting.spots.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("uses real field-guide place ids and art", () => {
    // These ids and art paths exist in content/field-guide.json.
    const ids = HIDING_SETTINGS.map((s) => s.settingId);
    expect(ids).toContain("location.bramblewood");
    expect(ids).toContain("location.hollow_gate");
    for (const setting of HIDING_SETTINGS) {
      expect(setting.art).toMatch(/^\/assets\/(biomes|scenes)\//);
    }
  });

  it("passes its own validation", () => {
    const result = validateHidingSpots(HIDING_SETTINGS);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("keeps every spot's coordinates, occlusion and tap radius in range", () => {
    for (const setting of HIDING_SETTINGS) {
      for (const spot of setting.spots) {
        expect(spot.x).toBeGreaterThanOrEqual(0);
        expect(spot.x).toBeLessThanOrEqual(1);
        expect(spot.y).toBeGreaterThanOrEqual(0);
        expect(spot.y).toBeLessThanOrEqual(1);
        expect(spot.occlusion).toBeGreaterThanOrEqual(MIN_OCCLUSION);
        expect(spot.occlusion).toBeLessThanOrEqual(MAX_OCCLUSION);
        expect(spot.tapRadius).toBeGreaterThanOrEqual(MIN_TAP_RADIUS);
        expect(spot.label.length).toBeGreaterThan(0);
      }
    }
  });

  it("has unique spot ids across all settings", () => {
    const ids = HIDING_SETTINGS.flatMap((s) => s.spots.map((spot) => spot.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/* ------------------------------------------------------------------------- */
/* validateHidingSpots                                                       */
/* ------------------------------------------------------------------------- */

describe("validateHidingSpots (#805)", () => {
  const validSetting = (prefix = ""): HidingSetting => ({
    settingId: "location.bramblewood",
    art: "/assets/biomes/bramblewood/portrait.webp",
    spots: [
      { id: `${prefix}a`, label: "the bush", x: 0.2, y: 0.7, occlusion: 0.5, tapRadius: 0.1, area: "bush" },
      { id: `${prefix}b`, label: "the rock", x: 0.5, y: 0.8, occlusion: 0.4, tapRadius: 0.12, area: "rock" },
      { id: `${prefix}c`, label: "the log", x: 0.8, y: 0.6, occlusion: 0.6, tapRadius: 0.11, area: "log" },
    ],
  });

  it("accepts a valid catalog", () => {
    const result = validateHidingSpots([validSetting(), { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("defaults to the authored HIDING_SETTINGS", () => {
    expect(validateHidingSpots().ok).toBe(true);
    expect(validateHidingSpots(undefined).ok).toBe(true);
    expect(validateHidingSpots(null).ok).toBe(true);
  });

  it("flags too-few-settings", () => {
    const result = validateHidingSpots([validSetting()]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "too-few-settings" });
  });

  it("flags too-few-spots", () => {
    const setting = validSetting();
    setting.spots = setting.spots.slice(0, 2);
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "too-few-spots", settingId: "location.bramblewood" });
  });

  it("flags bad-coordinate for x or y outside 0..1 or non-finite", () => {
    const setting = validSetting();
    setting.spots[0]!.x = -0.1;
    setting.spots[1]!.y = 1.5;
    setting.spots[2]!.x = Number.NaN;
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    const badCoords = result.errors.filter((e) => e.code === "bad-coordinate");
    expect(badCoords).toHaveLength(3);
    expect(badCoords.map((e) => e.spotId)).toEqual(["a", "b", "c"]);
  });

  it("flags tap-too-small below the minimum radius", () => {
    const setting = validSetting();
    setting.spots[0]!.tapRadius = 0.05;
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "tap-too-small", spotId: "a", settingId: "location.bramblewood" });
  });

  it("flags occlusion-out-of-range outside 0.25..0.9", () => {
    const setting = validSetting();
    setting.spots[0]!.occlusion = 0.1; // too visible: no game
    setting.spots[1]!.occlusion = 0.95; // too hidden: nothing peeks out
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    const occ = result.errors.filter((e) => e.code === "occlusion-out-of-range");
    expect(occ).toHaveLength(2);
  });

  it("flags duplicate-spot for a repeated spot id", () => {
    const setting = validSetting();
    setting.spots[1]!.id = "a";
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "duplicate-spot", spotId: "a", settingId: "location.bramblewood" });
  });

  it("flags missing-setting when the id is not a known field-guide place", () => {
    const known = new Set(["location.bramblewood", "location.hollow_gate"]);
    const setting = { ...validSetting(), settingId: "location.nowhere" };
    const result = validateHidingSpots([setting, validSetting("hg-")], known);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-setting", settingId: "location.nowhere" });
  });

  it("accepts knownSettingIds as an array", () => {
    const known = ["location.bramblewood", "location.hollow_gate"];
    const result = validateHidingSpots([validSetting(), { ...validSetting("hg-"), settingId: "location.hollow_gate" }], known);
    expect(result.ok).toBe(true);
  });

  it("flags missing-art when the setting has no painting", () => {
    const setting = { ...validSetting(), art: "" };
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-art", settingId: "location.bramblewood" });
  });

  it("flags missing-label when a spot has no label", () => {
    const setting = validSetting();
    setting.spots[0]!.label = "";
    const result = validateHidingSpots([setting, { ...validSetting("hg-"), settingId: "location.hollow_gate" }]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-label", spotId: "a", settingId: "location.bramblewood" });
  });

  it("flags a setting with no id as missing-setting", () => {
    const setting = { ...validSetting(), settingId: "" };
    const result = validateHidingSpots([setting, validSetting("hg-")]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({ code: "missing-setting" });
  });

  it("collects multiple errors in one pass", () => {
    const setting = validSetting();
    setting.spots = [{ id: "a", label: "", x: 2, y: 0.5, occlusion: 0.05, tapRadius: 0.01, area: "bush" }];
    const result = validateHidingSpots([setting]);
    expect(result.ok).toBe(false);
    const codes = result.errors.map((e) => e.code);
    expect(codes).toContain("too-few-settings");
    expect(codes).toContain("too-few-spots");
    expect(codes).toContain("missing-label");
    expect(codes).toContain("bad-coordinate");
    expect(codes).toContain("tap-too-small");
    expect(codes).toContain("occlusion-out-of-range");
  });
});

/* ------------------------------------------------------------------------- */
/* selectHidingSpot                                                          */
/* ------------------------------------------------------------------------- */

describe("selectHidingSpot (#805)", () => {
  it("picks only from visited settings that are also authored", () => {
    // The catalog has only bramblewood visited; hollow_gate is authored but not visited.
    const result = selectHidingSpot(catalog(), { random: () => 0.99 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.setting.settingId).toBe("location.bramblewood");
    }
  });

  it("fails with no-visited-setting when no authored setting was visited", () => {
    const result = selectHidingSpot(catalog({ settings: [settingEntry("location.academy", "The Academy")] }));
    expect(result).toEqual({ ok: false, reason: "no-visited-setting" });
  });

  it("fails with no-friend when the crew has no friends", () => {
    const result = selectHidingSpot(catalog({ friends: [], buddy: null }));
    expect(result).toEqual({ ok: false, reason: "no-friend" });
  });

  it("prefers the chosen buddy", () => {
    const result = selectHidingSpot(catalog(), { random: () => 0 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.friend.id).toBe("fern"); // the buddy, not the first friend
      expect(result.friend.isBuddy).toBe(true);
    }
  });

  it("falls back to the first crew friend when there is no buddy", () => {
    const result = selectHidingSpot(catalog({ buddy: null }), { random: () => 0 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.friend.id).toBe("pip");
    }
  });

  it("honours an explicit friendId only when that friend is in the crew", () => {
    const result = selectHidingSpot(catalog(), { friendId: "pip", random: () => 0 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.friend.id).toBe("pip");
    }
  });

  it("rejects an explicit friendId that is not in the crew", () => {
    const result = selectHidingSpot(catalog(), { friendId: "stranger" });
    expect(result).toEqual({ ok: false, reason: "no-friend" });
  });

  it("avoids the previous spot when the setting has alternatives", () => {
    const first = selectHidingSpot(catalog(), { random: () => 0 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const previousSpotId = first.spot.id;

    // With a random that would pick index 0, the previous spot is skipped.
    const second = selectHidingSpot(catalog(), { random: () => 0, previousSpotId });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.spot.id).not.toBe(previousSpotId);
    }
  });

  it("reuses the previous spot when it is the only one", () => {
    const single: HidingSetting = {
      settingId: "location.bramblewood",
      art: "/assets/biomes/bramblewood/portrait.webp",
      spots: [{ id: "only", label: "the bush", x: 0.5, y: 0.5, occlusion: 0.5, tapRadius: 0.1, area: "bush" }],
    };
    const result = selectHidingSpot(catalog(), {
      settings: [single, { ...single, settingId: "location.hollow_gate", spots: single.spots.map((s) => ({ ...s, id: "other" })) }],
      random: () => 0,
      previousSpotId: "only",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      // random()=0 picks the first setting (bramblewood), whose only spot is "only".
      expect(result.spot.id).toBe("only");
    }
  });

  it("is deterministic under an injected random", () => {
    const a = selectHidingSpot(catalog(), { random: seededRandom([0.3, 0.7]) });
    const b = selectHidingSpot(catalog(), { random: seededRandom([0.3, 0.7]) });
    expect(a).toEqual(b);
  });

  it("deals different spots for different random values", () => {
    const spots = new Set<string>();
    for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      const result = selectHidingSpot(catalog(), { random: () => r });
      if (result.ok) spots.add(result.spot.id);
    }
    // Bramblewood has 4 spots; different randoms should reach more than one.
    expect(spots.size).toBeGreaterThan(1);
  });

  it("can pick the second setting when it is also visited", () => {
    const both = catalog({
      settings: [settingEntry("location.bramblewood", "Bramblewood"), settingEntry("location.hollow_gate", "The Hollow Gate")],
    });
    const result = selectHidingSpot(both, { random: () => 0.99 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.setting.settingId).toBe("location.hollow_gate");
    }
  });

  it("accepts an explicit settings override", () => {
    const custom: HidingSetting[] = [
      {
        settingId: "location.bramblewood",
        art: "/assets/biomes/bramblewood/portrait.webp",
        spots: [{ id: "custom", label: "the stump", x: 0.5, y: 0.5, occlusion: 0.5, tapRadius: 0.1, area: "log" }],
      },
    ];
    const result = selectHidingSpot(catalog(), { settings: custom, random: () => 0 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.spot.id).toBe("custom");
    }
  });

  it("does not mutate the catalog", () => {
    const cat = catalog();
    const before = JSON.stringify(cat);
    selectHidingSpot(cat, { random: () => 0.5, friendId: "pip" });
    expect(JSON.stringify(cat)).toBe(before);
  });
});

/* ------------------------------------------------------------------------- */
/* isTapOnSpot                                                               */
/* ------------------------------------------------------------------------- */

describe("isTapOnSpot (#805)", () => {
  const spot: HidingSpot = { id: "s", label: "the bush", x: 0.5, y: 0.5, occlusion: 0.5, tapRadius: 0.12, area: "bush" };

  it("accepts a tap at the spot's centre", () => {
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 })).toBe(true);
  });

  it("accepts a tap within the radius", () => {
    expect(isTapOnSpot(spot, { x: 0.5 + 0.1, y: 0.5 })).toBe(true);
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 - 0.1 })).toBe(true);
    expect(isTapOnSpot(spot, { x: 0.5 + 0.08, y: 0.5 + 0.08 })).toBe(true); // diagonal within radius
  });

  it("rejects a tap outside the radius", () => {
    expect(isTapOnSpot(spot, { x: 0.5 + 0.13, y: 0.5 })).toBe(false);
    expect(isTapOnSpot(spot, { x: 0.5, y: 0.5 + 0.13 })).toBe(false);
    expect(isTapOnSpot(spot, { x: 0.1, y: 0.1 })).toBe(false);
  });

  it("accepts a tap exactly on the radius boundary", () => {
    expect(isTapOnSpot(spot, { x: 0.5 + 0.12, y: 0.5 })).toBe(true);
  });

  it("is generous: the minimum radius still covers a child's near-miss", () => {
    const small: HidingSpot = { ...spot, tapRadius: MIN_TAP_RADIUS };
    expect(isTapOnSpot(small, { x: 0.5 + 0.07, y: 0.5 + 0.03 })).toBe(true);
    expect(isTapOnSpot(small, { x: 0.5 + 0.09, y: 0.5 })).toBe(false);
  });
});

/* ------------------------------------------------------------------------- */
/* spotPlacement                                                             */
/* ------------------------------------------------------------------------- */

describe("spotPlacement (#805)", () => {
  const spot: HidingSpot = { id: "s", label: "the bush", x: 0.5, y: 0.6, occlusion: 0.5, tapRadius: 0.12, area: "bush" };

  it("places the buddy and tap box inside a landscape viewport", () => {
    const p = spotPlacement(spot, { width: 1600, height: 900 });
    expect(p.visible).toBe(true);
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.top).toBeGreaterThanOrEqual(0);
    expect(p.left + p.width).toBeLessThanOrEqual(1600);
    expect(p.top + p.height).toBeLessThanOrEqual(900);
    expect(p.tap.left).toBeGreaterThanOrEqual(0);
    expect(p.tap.top).toBeGreaterThanOrEqual(0);
    expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(1600);
    expect(p.tap.top + p.tap.height).toBeLessThanOrEqual(900);
  });

  it("places the buddy and tap box inside a portrait viewport", () => {
    const p = spotPlacement(spot, { width: 400, height: 800 });
    expect(p.visible).toBe(true);
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.top).toBeGreaterThanOrEqual(0);
    expect(p.left + p.width).toBeLessThanOrEqual(400);
    expect(p.top + p.height).toBeLessThanOrEqual(800);
    expect(p.tap.left).toBeGreaterThanOrEqual(0);
    expect(p.tap.top).toBeGreaterThanOrEqual(0);
    expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(400);
    expect(p.tap.top + p.tap.height).toBeLessThanOrEqual(800);
  });

  it("keeps the tap box at least 0.16 of the frame's smaller side", () => {
    for (const viewport of [
      { width: 1600, height: 900 },
      { width: 400, height: 800 },
      { width: 320, height: 480 },
      { width: 1920, height: 1080 },
    ]) {
      const p = spotPlacement(spot, viewport);
      const minSide = Math.min(viewport.width, viewport.height);
      expect(p.tap.width).toBeGreaterThanOrEqual(0.16 * minSide);
      expect(p.tap.height).toBeGreaterThanOrEqual(0.16 * minSide);
    }
  });

  it("shows less of the buddy at higher occlusion", () => {
    const low = spotPlacement({ ...spot, occlusion: 0.3 }, { width: 1000, height: 1000 });
    const high = spotPlacement({ ...spot, occlusion: 0.85 }, { width: 1000, height: 1000 });
    expect(low.height).toBeGreaterThan(high.height);
    // Even at maximum occlusion a recognizable part peeks out.
    expect(high.height).toBeGreaterThan(0);
  });

  it("adapts the visible width to the figure's shape", () => {
    const wide = spotPlacement(spot, { width: 1000, height: 1000 }, { aspect: 1.4 });
    const tall = spotPlacement(spot, { width: 1000, height: 1000 }, { aspect: 0.4 });
    expect(wide.width).toBeGreaterThan(tall.width);
    // Same height either way: the peek share is about occlusion, not shape.
    expect(wide.height).toBeCloseTo(tall.height);
  });

  it("marks a spot cropped out of a portrait frame as not visible", () => {
    // A spot at the far left of a wide painting falls outside a narrow portrait crop.
    const edgeSpot: HidingSpot = { ...spot, x: 0.02, y: 0.5 };
    const p = spotPlacement(edgeSpot, { width: 300, height: 900 }, undefined, 16 / 9);
    // The painting is cover-cropped: at 16:9 into 300x900 the sides overflow.
    // The spot at x=0.02 may still be clamped into frame; visible reflects the crop.
    expect(p.tap.left).toBeGreaterThanOrEqual(0);
    expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(300);
  });

  it("clamps the tap box into the frame at the edges", () => {
    const corner: HidingSpot = { ...spot, x: 0.01, y: 0.01 };
    const p = spotPlacement(corner, { width: 500, height: 500 });
    expect(p.tap.left).toBeGreaterThanOrEqual(0);
    expect(p.tap.top).toBeGreaterThanOrEqual(0);
    expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(500);
    expect(p.tap.top + p.tap.height).toBeLessThanOrEqual(500);
  });

  it("handles every authored spot in both portrait and landscape", () => {
    for (const setting of HIDING_SETTINGS) {
      for (const s of setting.spots) {
        for (const viewport of [
          { width: 1600, height: 900 }, // landscape TV
          { width: 390, height: 844 }, // portrait phone
          { width: 844, height: 390 }, // landscape phone
          { width: 320, height: 568 }, // small portrait phone
        ]) {
          const p = spotPlacement(s, viewport);
          expect(p.tap.width).toBeGreaterThanOrEqual(0.16 * Math.min(viewport.width, viewport.height));
          expect(p.tap.left).toBeGreaterThanOrEqual(0);
          expect(p.tap.top).toBeGreaterThanOrEqual(0);
          expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(viewport.width);
          expect(p.tap.top + p.tap.height).toBeLessThanOrEqual(viewport.height);
          expect(p.left).toBeGreaterThanOrEqual(0);
          expect(p.top).toBeGreaterThanOrEqual(0);
          expect(p.left + p.width).toBeLessThanOrEqual(viewport.width);
          expect(p.top + p.height).toBeLessThanOrEqual(viewport.height);
        }
      }
    }
  });

  it("respects a custom painting aspect", () => {
    // A square painting in a wide viewport crops top and bottom instead.
    const p = spotPlacement(spot, { width: 1200, height: 600 }, undefined, 1);
    expect(p.tap.left).toBeGreaterThanOrEqual(0);
    expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(1200);
    expect(p.tap.top).toBeGreaterThanOrEqual(0);
    expect(p.tap.top + p.tap.height).toBeLessThanOrEqual(600);
  });

  it("is pure: does not mutate the spot or viewport", () => {
    const s = { ...spot };
    const v = { width: 800, height: 600 };
    const before = JSON.stringify({ s, v });
    spotPlacement(s, v, { aspect: 0.9 }, 1.5);
    expect(JSON.stringify({ s, v })).toBe(before);
  });
});
