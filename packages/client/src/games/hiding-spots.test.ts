/**
 * Hide and Seek's spots (#805): the authored data against the real content,
 * the checks on bad data, the choice of a round, and placement across figure
 * shapes and screen crops.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { FieldGuide } from "@kad/shared";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import { campGameCatalog } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type Box,
  type HidingSetting,
  type HidingSpot,
} from "./hiding-spots";

const repoFile = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8"));
const guide = repoFile("content/field-guide.json") as FieldGuide;
const placeIds = Object.values(guide.entries).filter((e) => e.category === "places").map((e) => e.id);

const spots = HIDING_SETTINGS.flatMap((s) => s.spots);
const [conservatory, academy] = HIDING_SETTINGS as [HidingSetting, HidingSetting];

const friend = (id: string, isBuddy = false): CampGameEntry => ({
  id, kind: "friend", name: id, art: `/assets/entities/${id}/assembled.png`, source: "crew", isBuddy,
});
const visited = (id: string): CampGameEntry => ({
  id, kind: "setting", name: id, art: guide.entries[id]!.art ?? null, source: "household",
});

function catalog(overrides: Partial<CampGameCatalog> = {}): CampGameCatalog {
  const friends = overrides.friends ?? [friend("pip"), friend("fern", true)];
  return {
    ...campGameCatalog(null),
    settings: [visited(conservatory.settingId), visited(academy.settingId)],
    friends,
    buddy: friends.find((f) => f.isBuddy) ?? null,
    ...overrides,
  };
}

function chosen(...args: Parameters<typeof selectHidingSpot>) {
  const result = selectHidingSpot(...args);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

describe("HIDING_SETTINGS (#805)", () => {
  it("passes its own checks against the Field Guide's places", () => {
    expect(validateHidingSpots(HIDING_SETTINGS, placeIds)).toEqual({ ok: true, errors: [] });
  });

  it("uses each place's own painting, which the asset lock holds", () => {
    const lock = JSON.stringify(repoFile("assets.lock.json"));
    for (const setting of HIDING_SETTINGS) {
      expect(setting.art).toBe(guide.entries[setting.settingId]?.art);
      expect(lock).toContain(`"${setting.art.slice(1)}"`);
    }
  });

  it("is offered once the household's book lists the place", () => {
    const book = { fieldGuide: { [academy.settingId]: { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" } } };
    const real = campGameCatalog(book as never, { fieldGuide: guide });
    const result = chosen({ ...real, friends: [friend("pip")] });
    expect(result.setting.settingId).toBe(academy.settingId);
  });
});

describe("validateHidingSpots", () => {
  const broken = (change: Partial<HidingSpot>) =>
    validateHidingSpots([{ ...conservatory, spots: [{ ...conservatory.spots[0]!, ...change }, ...conservatory.spots.slice(1)] }, academy]);

  it.each([
    [{ x: -0.1 }, "bad-coordinate"],
    [{ y: 1.1 }, "bad-coordinate"],
    [{ x: Number.NaN }, "bad-coordinate"],
    [{ y: undefined as unknown as number }, "bad-coordinate"],
    [{ tapRadius: 0.079 }, "tap-too-small"],
    [{ tapRadius: Number.NaN }, "tap-too-small"],
    [{ occlusion: 0.24 }, "occlusion-out-of-range"],
    [{ occlusion: 0.91 }, "occlusion-out-of-range"],
    [{ label: "  " }, "missing-label"],
  ])("reports %o as %s", (change, code) => {
    expect(broken(change)).toEqual({
      ok: false,
      errors: [{ code, settingId: conservatory.settingId, spotId: conservatory.spots[0]!.id }],
    });
  });

  it("accepts the limits themselves", () => {
    expect(broken({ x: 0, y: 1, tapRadius: 0.08, occlusion: 0.25 }).ok).toBe(true);
    expect(broken({ occlusion: 0.9 }).ok).toBe(true);
  });

  it("reports missing references, short lists and repeated ids", () => {
    const codes = (settings: HidingSetting[], known?: string[]) =>
      validateHidingSpots(settings, known).errors.map((e) => e.code);
    expect(codes([conservatory])).toEqual(["too-few-settings"]);
    expect(codes([conservatory, conservatory]).filter((c) => c === "too-few-settings")).toHaveLength(1);
    expect(codes([conservatory, { ...academy, spots: academy.spots.slice(1) }])).toEqual(["too-few-spots"]);
    expect(codes([conservatory, { ...academy, art: "" }])).toEqual(["missing-art"]);
    expect(codes([conservatory, { ...academy, settingId: "location.nowhere" }], placeIds)).toEqual(["missing-setting"]);
    expect(codes([conservatory, { ...academy, settingId: "" }])).toEqual(["missing-setting"]);
    expect(codes([conservatory, { ...academy, spots: conservatory.spots }])).toEqual(Array(3).fill("duplicate-spot"));
  });
});

describe("selectHidingSpot", () => {
  it("uses only visited, authored settings", () => {
    const only = catalog({ settings: [visited(academy.settingId), visited("biome.plains")] });
    for (let i = 0; i < 20; i++) {
      expect(chosen(only, { random: () => i / 20 }).setting.settingId).toBe(academy.settingId);
    }
    for (const settings of [[], [visited("biome.plains")], [{ ...visited(academy.settingId), art: null }]]) {
      expect(selectHidingSpot(catalog({ settings }))).toEqual({ ok: false, reason: "no-visited-setting" });
    }
  });

  it("prefers the buddy, honours a crew friend asked for, and ignores a stranger", () => {
    expect(chosen(catalog()).friend.id).toBe("fern");
    expect(chosen(catalog(), { friendId: "pip" }).friend.id).toBe("pip");
    expect(chosen(catalog(), { friendId: "stranger" }).friend.id).toBe("fern");
    const noBuddy = catalog({ friends: [friend("pip"), friend("sol")] });
    expect(chosen(noBuddy, { random: () => 0 }).friend.id).toBe("pip");
    expect(chosen(noBuddy, { random: () => 0.99 }).friend.id).toBe("sol");
  });

  it("needs a friend with a picture", () => {
    for (const friends of [[], [{ ...friend("pip"), art: null }]]) {
      expect(selectHidingSpot(catalog({ friends }))).toEqual({ ok: false, reason: "no-friend" });
    }
  });

  it("does not repeat the last spot while there is another", () => {
    for (const spot of spots) {
      for (let i = 0; i < 20; i++) {
        expect(chosen(catalog(), { previousSpotId: spot.id, random: () => i / 20 }).spot.id).not.toBe(spot.id);
      }
    }
    const single = [{ ...academy, spots: [academy.spots[0]!] }];
    expect(chosen(catalog(), { settings: single, previousSpotId: academy.spots[0]!.id }).spot).toBe(academy.spots[0]);
  });

  it("follows the injected random, staying in range, and never deals a broken spot", () => {
    const ids = [0, 0.99, 1, -1, Number.NaN].map((r) => chosen(catalog(), { random: () => r }).spot.id);
    expect(ids).toEqual([spots[0]!.id, spots[5]!.id, spots[5]!.id, spots[0]!.id, spots[0]!.id]);
    const settings = [{ ...academy, spots: [{ ...academy.spots[0]!, x: 4 }, academy.spots[1]!] }];
    expect(chosen(catalog(), { settings, random: () => 0 }).spot.id).toBe(academy.spots[1]!.id);
  });

  it("changes nothing and fetches nothing", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const book = catalog();
    const before = JSON.stringify([book, HIDING_SETTINGS]);
    const { spot } = chosen(book);
    spotPlacement(spot, { width: 390, height: 844 });
    validateHidingSpots();
    expect(JSON.stringify([book, HIDING_SETTINGS])).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});

describe("isTapOnSpot", () => {
  it("counts a tap anywhere within the radius", () => {
    for (const spot of spots) {
      expect(isTapOnSpot(spot, spot)).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius * 0.99, y: spot.y })).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x, y: spot.y - spot.tapRadius * 0.99 })).toBe(true);
      expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius * 1.01, y: spot.y })).toBe(false);
      expect(isTapOnSpot(spot, { x: Number.NaN, y: spot.y })).toBe(false);
    }
  });
});

describe("spotPlacement", () => {
  const viewports = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 720 },
  ];
  const figures = [undefined, { width: 500, height: 900 }, { width: 900, height: 400 }, { width: 1, height: 8 }, { width: 8, height: 1 }];
  const inFrame = (box: Box) => {
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(1);
    expect(box.top + box.height).toBeLessThanOrEqual(1);
  };

  it.each(viewports)("keeps every spot and shape in frame and on its cover at $width x $height", (viewport) => {
    for (const spot of spots) {
      for (const figure of figures) {
        const at = spotPlacement(spot, viewport, figure);
        expect(at.visible).toBe(true);
        inFrame(at);
        inFrame(at.tap);
        expect(at.tap.width).toBeGreaterThanOrEqual(0.16);
        expect(at.tap.height).toBeGreaterThanOrEqual(0.16);

        // The painting still covers the screen, at its own proportions.
        const { painting } = at;
        expect(painting.left).toBeLessThanOrEqual(0);
        expect(painting.top).toBeLessThanOrEqual(0);
        expect(painting.left + painting.width).toBeGreaterThanOrEqual(1 - 1e-9);
        expect(painting.top + painting.height).toBeGreaterThanOrEqual(1 - 1e-9);
        expect((painting.width * viewport.width) / (painting.height * viewport.height)).toBeCloseTo(16 / 9);

        // The cover's edge crosses the buddy at the authored point of the painting.
        expect(at.left + at.width / 2).toBeCloseTo(painting.left + spot.x * painting.width);
        expect(at.top + at.height * (1 - spot.occlusion)).toBeCloseTo(painting.top + spot.y * painting.height);

        // The part that shows is inside the tap box.
        expect(at.tap.left).toBeLessThanOrEqual(at.left + 1e-9);
        expect(at.tap.left + at.tap.width).toBeGreaterThanOrEqual(at.left + at.width - 1e-9);
        expect(at.tap.top).toBeLessThanOrEqual(at.top + 1e-9);
        expect(at.tap.top + at.tap.height).toBeGreaterThanOrEqual(at.top + at.height * (1 - spot.occlusion) - 1e-9);

        if (figure) {
          const drawn = (at.width * viewport.width) / (at.height * viewport.height);
          expect(drawn).toBeCloseTo(figure.width / figure.height);
        }
      }
    }
  });

  it("slides the crop only when the spot would be off screen", () => {
    const portrait = { width: 390, height: 844 };
    const centred = (at: { painting: Box }) => (1 - at.painting.width) / 2;
    const middle = spotPlacement(conservatory.spots[1]!, portrait);
    expect(middle.painting.left).toBeCloseTo(centred(middle));
    const side = spotPlacement(conservatory.spots[0]!, portrait);
    expect(side.painting.left).toBeGreaterThan(centred(side));
    expect(side.left).toBe(0);
  });

  it("stays in frame for spots at the painting's very edges, in either painting shape", () => {
    for (const x of [0, 1]) {
      for (const y of [0, 1]) {
        for (const viewport of viewports) {
          for (const aspect of [16 / 9, 9 / 16]) {
            const at = spotPlacement({ ...spots[0]!, x, y }, viewport, undefined, aspect);
            inFrame(at);
            inFrame(at.tap);
          }
        }
      }
    }
  });

  it("draws nothing for a viewport or spot with no size or position", () => {
    for (const viewport of [{ width: 0, height: 800 }, { width: 400, height: Number.NaN }]) {
      expect(spotPlacement(spots[0]!, viewport).visible).toBe(false);
    }
    expect(spotPlacement({ ...spots[0]!, x: Number.NaN }, viewports[0]!).visible).toBe(false);
  });
});
