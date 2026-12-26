/**
 * Hide and Seek's hiding spots (#805): authored against real Field Guide
 * places and paintings, dealt only from what the catalog says was visited, and
 * placed in frame on portrait and landscape crops.
 */

import { describe, expect, it } from "vitest";
import { CLASS_PLACE_GUIDE_ID, type FieldGuide, type JournalResponse } from "@kad/shared";
import guideContent from "../../../../content/field-guide.json";
import lock from "../../../../assets.lock.json";
import { campGameCatalog, type CampGameCatalog, type CampGameEntry } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
  type HidingSpot,
  type PlacementBox,
} from "./hiding-spots";

const guide = guideContent as unknown as FieldGuide;
const placeIds = Object.values(guide.entries).filter((e) => e.category === "places").map((e) => e.id);
const allSpots = HIDING_SETTINGS.flatMap((s) => s.spots);

const friend = (id: string, isBuddy = false, art: string | null = `/assets/entities/${id}/assembled.png`): CampGameEntry => ({
  id, kind: "friend", name: id, art, source: "crew", isBuddy,
});
const visited = (...ids: string[]): CampGameEntry[] =>
  ids.map((id) => ({ id, kind: "setting", name: id, art: guide.entries[id]?.art ?? null, source: "household" }));
const catalogOf = (settingIds: string[], friends: CampGameEntry[]): CampGameCatalog => ({
  ...campGameCatalog(null),
  settings: visited(...settingIds),
  friends,
  buddy: friends.find((f) => f.isBuddy) ?? null,
});
const everywhere = HIDING_SETTINGS.map((s) => s.settingId);
/** Every value `random` can lead to, for lists no longer than `steps`. */
const sweep = (steps = 60) => Array.from({ length: steps }, (_, i) => () => (i + 0.5) / steps);

describe("HIDING_SETTINGS (#805)", () => {
  it("validates, with at least two settings of three spots", () => {
    expect(validateHidingSpots(HIDING_SETTINGS, placeIds)).toEqual({ ok: true, errors: [] });
    expect(validateHidingSpots()).toEqual({ ok: true, errors: [] });
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const setting of HIDING_SETTINGS) expect(setting.spots.length).toBeGreaterThanOrEqual(3);
  });

  it("uses each place's own stored painting, and places a party can have visited", () => {
    const classPlaces: string[] = Object.values(CLASS_PLACE_GUIDE_ID);
    for (const setting of HIDING_SETTINGS) {
      expect(classPlaces).toContain(setting.settingId);
      expect(setting.art).toBe(guide.entries[setting.settingId]?.art);
      expect(Object.keys(lock.files)).toContain(setting.art.slice(1));
    }
  });
});

describe("validateHidingSpots", () => {
  const copy = (): HidingSetting[] => structuredClone(HIDING_SETTINGS);
  const codes = (settings: HidingSetting[], known: string[] = placeIds) =>
    validateHidingSpots(settings, known).errors.map((e) => e.code);

  it.each<[string, Partial<HidingSpot>]>([
    ["bad-coordinate", { x: -0.1 }],
    ["bad-coordinate", { y: 1.2 }],
    ["bad-coordinate", { x: Number.NaN }],
    ["bad-coordinate", { y: undefined as unknown as number }],
    ["tap-too-small", { tapRadius: 0.079 }],
    ["occlusion-out-of-range", { occlusion: 0.2 }],
    ["occlusion-out-of-range", { occlusion: 0.95 }],
    ["missing-label", { label: "  " }],
  ])("reports %s with the spot it is in", (code, patch) => {
    const settings = copy();
    Object.assign(settings[0]!.spots[0]!, patch);
    expect(validateHidingSpots(settings, placeIds)).toEqual({
      ok: false,
      errors: [{ code, settingId: settings[0]!.settingId, spotId: settings[0]!.spots[0]!.id }],
    });
  });

  it("accepts the edges of every range", () => {
    const settings = copy();
    Object.assign(settings[0]!.spots[0]!, { x: 0, y: 1, tapRadius: 0.08, occlusion: 0.25 });
    Object.assign(settings[0]!.spots[1]!, { x: 1, y: 0, occlusion: 0.9 });
    expect(codes(settings)).toEqual([]);
  });

  it("reports missing references and short lists", () => {
    const unknown = copy();
    unknown[0]!.settingId = "location.nowhere";
    expect(codes(unknown)).toEqual(["missing-setting"]);

    const noArt = copy();
    noArt[1]!.art = "";
    expect(codes(noArt)).toEqual(["missing-art"]);

    const duplicate = copy();
    duplicate[1]!.spots[0]!.id = duplicate[0]!.spots[0]!.id;
    expect(codes(duplicate)).toEqual(["duplicate-spot"]);

    const short = copy();
    short[0]!.spots.pop();
    expect(codes(short)).toEqual(["too-few-spots"]);

    expect(codes(copy().slice(0, 1))).toEqual(["too-few-settings"]);
    expect(codes([])).toEqual(["too-few-settings"]);
    expect(codes([{} as HidingSetting, ...copy()])).toEqual(["missing-setting", "missing-art", "too-few-spots"]);
  });
});

describe("selectHidingSpot", () => {
  const crew = [friend("pip"), friend("fern", true)];

  it("deals only visited settings", () => {
    const catalog = catalogOf(["location.academy", "location.bramblewood"], crew);
    for (const random of sweep()) {
      const result = selectHidingSpot(catalog, { random });
      expect(result.ok && result.setting.settingId).toBe("location.academy");
      expect(result.ok && result.setting.spots).toContain(result.ok && result.spot);
    }
    expect(selectHidingSpot(catalogOf(["location.bramblewood"], crew))).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(catalogOf([], crew))).toEqual({ ok: false, reason: "no-visited-setting" });
  });

  it("prefers the buddy, and honors a friend asked for only from the crew", () => {
    const catalog = catalogOf(everywhere, crew);
    const chosen = (friendId?: string) => {
      const result = selectHidingSpot(catalog, { friendId, random: () => 0 });
      return result.ok ? result.friend.id : result.reason;
    };
    expect(chosen()).toBe("fern");
    expect(chosen("pip")).toBe("pip");
    expect(chosen("another-crews-friend")).toBe("fern");
  });

  it("takes any drawable friend when there is no drawable buddy", () => {
    const catalog = catalogOf(everywhere, [friend("fern", true, null), friend("pip"), friend("sol")]);
    const dealt = new Set(sweep().map((random) => {
      const result = selectHidingSpot(catalog, { random, friendId: "fern" });
      return result.ok ? result.friend.id : result.reason;
    }));
    expect([...dealt].sort()).toEqual(["pip", "sol"]);
    expect(selectHidingSpot(catalogOf(everywhere, []))).toEqual({ ok: false, reason: "no-friend" });
    expect(selectHidingSpot(catalogOf(everywhere, [friend("fern", true, null)]))).toEqual({ ok: false, reason: "no-friend" });
  });

  it("avoids the previous spot while there is another", () => {
    const catalog = catalogOf(everywhere, crew);
    for (const { id } of allSpots) {
      const dealt = sweep().map((random) => {
        const result = selectHidingSpot(catalog, { random, previousSpotId: id });
        return result.ok ? result.spot.id : result.reason;
      });
      expect(dealt).not.toContain(id);
      expect(new Set(dealt).size).toBe(allSpots.length - 1);
    }
    const only: HidingSetting[] = [{ ...HIDING_SETTINGS[0]!, spots: [HIDING_SETTINGS[0]!.spots[0]!] }];
    const again = selectHidingSpot(catalog, { settings: only, previousSpotId: only[0]!.spots[0]!.id });
    expect(again.ok && again.spot.id).toBe(only[0]!.spots[0]!.id);
  });

  it("never deals a broken spot, is repeatable, and changes nothing", () => {
    const settings = structuredClone(HIDING_SETTINGS);
    settings[0]!.spots[0]!.x = 4;
    const catalog = catalogOf(everywhere, crew);
    const before = JSON.stringify([catalog, settings]);
    for (const random of sweep()) {
      const result = selectHidingSpot(catalog, { random, settings });
      expect(result.ok && result.spot.id).not.toBe(settings[0]!.spots[0]!.id);
      expect(selectHidingSpot(catalog, { random, settings })).toEqual(result);
    }
    expect(JSON.stringify([catalog, settings])).toBe(before);
    expect(selectHidingSpot(catalog, { random: () => 1 }).ok).toBe(true);
  });

  it("works from a real saved book", () => {
    const book = {
      heroes: [{ id: "hero-a", inventory: [] }],
      fieldGuide: { "location.rookery": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" } },
      camp: {
        crews: [{ crew: null, name: "Otters", friends: [{ id: "pip", name: "Pip", figure: "entities/pip" }] }],
        kits: { "hero-a": { buddies: { "": "pip" } } },
      },
    } as unknown as JournalResponse;
    const result = selectHidingSpot(campGameCatalog(book, { fieldGuide: guide }));
    expect(result).toMatchObject({ ok: true, setting: { settingId: "location.rookery" }, friend: { id: "pip" } });
  });
});

describe("isTapOnSpot", () => {
  it("is generous around the spot and misses elsewhere", () => {
    for (const spot of allSpots) {
      expect(isTapOnSpot(spot, spot)).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius * 0.95, y: spot.y })).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x, y: spot.y - spot.tapRadius * 0.95 })).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius * 1.1, y: spot.y })).toBe(false);
      expect(isTapOnSpot(spot, { x: Number.NaN, y: spot.y })).toBe(false);
    }
  });
});

describe("spotPlacement", () => {
  const viewports = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
    { width: 844, height: 390 },
    { width: 2560, height: 1080 },
  ];
  const figures = [undefined, { width: 1, height: 3 }, { width: 3, height: 1 }, { width: 70, height: 72 }];
  const inFrame = (box: PlacementBox) => {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(1);
    expect(box.top + box.height).toBeLessThanOrEqual(1);
  };

  it("keeps every spot in frame and on its painted point, for any figure shape and crop", () => {
    for (const spot of allSpots) {
      for (const viewport of viewports) {
        for (const figure of figures) {
          const placed = spotPlacement(spot, viewport, figure);
          expect(placed.visible).toBe(true);
          inFrame(placed);
          inFrame(placed.tap);
          expect(placed.tap.width).toBeGreaterThanOrEqual(0.16);
          expect(placed.tap.height).toBeGreaterThanOrEqual(0.16);
          // The tap box covers the whole figure box, so the part peeking out too.
          expect(placed.tap.left).toBeLessThanOrEqual(placed.left + 1e-9);
          expect(placed.tap.top).toBeLessThanOrEqual(placed.top + 1e-9);
          expect(placed.tap.left + placed.tap.width).toBeGreaterThanOrEqual(placed.left + placed.width - 1e-9);
          expect(placed.tap.top + placed.tap.height).toBeGreaterThanOrEqual(placed.top + placed.height - 1e-9);
          // Read back through the returned crop, the figure's middle is the authored point.
          const screen = viewport.width / viewport.height;
          const across = Math.max(1, 16 / 9 / screen);
          const down = Math.max(1, screen / (16 / 9));
          expect((placed.left + placed.width / 2 - (1 - across) * placed.objectPosition.x) / across).toBeCloseTo(spot.x);
          expect((placed.top + placed.height / 2 - (1 - down) * placed.objectPosition.y) / down).toBeCloseTo(spot.y);
          const shape = figure ? figure.width / figure.height : 1;
          expect((placed.width * viewport.width) / (placed.height * viewport.height)).toBeCloseTo(shape);
        }
      }
    }
  });

  it("stays centered where the painting fits, and pans a portrait crop to a side spot", () => {
    const [left, middle] = HIDING_SETTINGS[0]!.spots as [HidingSpot, HidingSpot];
    const wide = spotPlacement(left, { width: 1600, height: 900 });
    expect(wide.left + wide.width / 2).toBeCloseTo(left.x);
    expect(wide.top + wide.height / 2).toBeCloseTo(left.y);
    const phone = { width: 390, height: 844 };
    expect(spotPlacement(middle, phone).objectPosition.x).toBeCloseTo(0.5);
    expect(spotPlacement(left, phone).objectPosition.x).toBeLessThan(0.5);
  });

  it("keeps a spot on the painting's corner in frame", () => {
    for (const x of [0, 1]) {
      for (const viewport of viewports) {
        const placed = spotPlacement({ ...allSpots[0]!, x, y: x }, viewport);
        inFrame(placed);
        inFrame(placed.tap);
      }
    }
  });

  it("places nothing for a bad coordinate or viewport", () => {
    const spot = allSpots[0]!;
    const viewport = { width: 390, height: 844 };
    expect(spotPlacement({ ...spot, x: Number.NaN }, viewport).visible).toBe(false);
    expect(spotPlacement({ ...spot, y: 2 }, viewport).visible).toBe(false);
    expect(spotPlacement(spot, { width: 0, height: 844 }).visible).toBe(false);
    const fallback = spotPlacement(spot, viewport, { width: 0, height: 0 }, Number.NaN);
    expect(fallback).toEqual(spotPlacement(spot, viewport));
  });
});
