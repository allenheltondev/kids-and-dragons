/**
 * Hide and Seek's hiding places (#805): the authored settings against the real
 * Field Guide and asset lock, validation, selection and placement.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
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

const read = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8")) as T;
const guide = read<FieldGuide>("content/field-guide.json");
const lock = read<{ files: Record<string, unknown> }>("assets.lock.json");

const spots = HIDING_SETTINGS.flatMap((setting) => setting.spots);
const [first, second] = HIDING_SETTINGS as [HidingSetting, HidingSetting];

const friend = (id: string, figure = `entities/${id}`) => ({ id, name: id, figure, reactions: [], source: "Met" });

/** The catalog of a household that has visited `places`, with a crew of `friends`. */
function catalog(places: string[], friends = [friend("pip"), friend("fern")], buddy: string | null = "fern") {
  const snapshot = {
    heroes: [{ id: "hero", name: "Ada", inventory: [] }],
    fieldGuide: Object.fromEntries(places.map((id) => [id, { firstFoundBy: "p", foundAt: "2026-01-01T00:00:00Z" }])),
    camp: {
      crews: [{ crew: null, name: "Crew", camp: { frameStage: 1, owned: [], placed: {}, grownBy: [] }, friends }],
      kits: { hero: { buddies: buddy ? { "": buddy } : {} } },
    },
  } as unknown as JournalResponse;
  return campGameCatalog(snapshot, { fieldGuide: guide });
}

/** A repeatable random walking through `values`. */
const from = (...values: number[]) => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

const inside = (box: Box) => {
  expect(box.left).toBeGreaterThanOrEqual(-1e-9);
  expect(box.top).toBeGreaterThanOrEqual(-1e-9);
  expect(box.left + box.width).toBeLessThanOrEqual(1 + 1e-9);
  expect(box.top + box.height).toBeLessThanOrEqual(1 + 1e-9);
};

describe("HIDING_SETTINGS (#805)", () => {
  it("passes validation", () => {
    expect(validateHidingSpots()).toEqual({ ok: true, errors: [] });
  });

  it("names real Field Guide places and their stored paintings", () => {
    for (const setting of HIDING_SETTINGS) {
      const entry = guide.entries[setting.settingId];
      expect(entry?.category).toBe("places");
      expect(setting.art).toBe(entry?.art);
      expect(lock.files).toHaveProperty([setting.art.slice(1)]);
    }
  });

  it("keeps every buddy box on its painting", () => {
    for (const spot of spots) {
      const at = spotPlacement(spot, { width: 1600, height: 900 });
      expect(at.painting).toEqual({ left: 0, top: 0, width: 1, height: 1 });
      // Nothing had to be pushed back on: the box is still centred on the spot across the peek.
      if (spot.peek === "top") expect(at.left + at.width / 2).toBeCloseTo(spot.x);
      else expect(at.top + at.height / 2).toBeCloseTo(spot.y);
    }
  });
});

describe("validateHidingSpots", () => {
  const withSpot = (change: Partial<HidingSpot>): HidingSetting[] => [
    { ...first, spots: [{ ...first.spots[0]!, ...change }, ...first.spots.slice(1)] },
    second,
  ];
  const codes = (settings: HidingSetting[], known?: string[]) =>
    validateHidingSpots(settings, known).errors.map((error) => error.code);

  it.each([
    ["bad-coordinate", { x: -0.01 }],
    ["bad-coordinate", { x: 1.01 }],
    ["bad-coordinate", { y: Number.NaN }],
    ["bad-coordinate", { y: Number.POSITIVE_INFINITY }],
    ["bad-coordinate", { area: { width: 0, height: 0.2 } }],
    ["bad-coordinate", { area: undefined as unknown as HidingSpot["area"] }],
    ["tap-too-small", { tapRadius: 0.079 }],
    ["occlusion-out-of-range", { occlusion: 0.24 }],
    ["occlusion-out-of-range", { occlusion: 0.91 }],
    ["missing-label", { label: " " }],
  ] as const)("reports %s", (code, change) => {
    expect(validateHidingSpots(withSpot(change))).toEqual({
      ok: false,
      errors: [{ code, spotId: first.spots[0]!.id, settingId: first.settingId }],
    });
  });

  it("accepts the limits themselves", () => {
    expect(validateHidingSpots(withSpot({ x: 0, y: 1, tapRadius: 0.08, occlusion: 0.25 })).ok).toBe(true);
    expect(validateHidingSpots(withSpot({ occlusion: 0.9 })).ok).toBe(true);
  });

  it("reports missing references and too little to play", () => {
    expect(codes([first])).toEqual(["too-few-settings"]);
    expect(codes([first, first])).toContain("too-few-settings");
    expect(codes([first, { ...second, spots: second.spots.slice(0, 2) }])).toEqual(["too-few-spots"]);
    expect(codes([first, { ...second, art: "" }])).toEqual(["missing-art"]);
    expect(codes([first, { ...second, settingId: "location.nowhere" }])).toEqual(["missing-setting"]);
    expect(codes([first, second], [first.settingId])).toEqual(["missing-setting"]);
    expect(codes(withSpot({ id: second.spots[0]!.id }))).toEqual(["duplicate-spot"]);
  });
});

describe("selectHidingSpot", () => {
  const everywhere = HIDING_SETTINGS.map((setting) => setting.settingId);

  it("deals only visited settings", () => {
    const visited = catalog([second.settingId, "location.bramblewood"]);
    for (let roll = 0; roll < 1; roll += 0.05) {
      const dealt = selectHidingSpot(visited, { random: () => roll });
      expect(dealt.ok && dealt.setting).toBe(second);
      expect(dealt.ok && second.spots.includes(dealt.spot)).toBe(true);
    }
    expect(selectHidingSpot(catalog(["location.bramblewood"]))).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(catalog([]))).toEqual({ ok: false, reason: "no-visited-setting" });
  });

  it("never deals a broken spot or a setting with no painting", () => {
    const visited = catalog([first.settingId]);
    const broken = { ...first, spots: [{ ...first.spots[0]!, x: 2 }, first.spots[1]!] };
    const dealt = selectHidingSpot(visited, { settings: [broken], random: () => 0 });
    expect(dealt.ok && dealt.spot.id).toBe(first.spots[1]!.id);
    expect(selectHidingSpot(visited, { settings: [{ ...first, art: "" }] })).toEqual({
      ok: false,
      reason: "no-visited-setting",
    });
  });

  it("prefers the buddy, honours a friend of the crew and ignores a stranger", () => {
    const visited = catalog(everywhere);
    const who = (friendId?: string) => {
      const dealt = selectHidingSpot(visited, { friendId, random: () => 0 });
      return dealt.ok && dealt.friend.id;
    };
    expect(who()).toBe("fern");
    expect(who("pip")).toBe("pip");
    expect(who("stranger")).toBe("fern");
  });

  it("picks another friend when there is no usable buddy, and says when there is none", () => {
    const noBuddy = selectHidingSpot(catalog(everywhere, undefined, null), { random: from(0, 0.99) });
    expect(noBuddy.ok && noBuddy.friend.id).toBe("fern");
    // A figure the game cannot draw is not a friend who can hide.
    const undrawable = [friend("pip"), friend("fern", "nowhere/fern")];
    const dealt = selectHidingSpot(catalog(everywhere, undrawable), { friendId: "fern", random: () => 0 });
    expect(dealt.ok && dealt.friend.id).toBe("pip");
    expect(selectHidingSpot(catalog(everywhere, []))).toEqual({ ok: false, reason: "no-friend" });
  });

  it("skips the last spot while there is another", () => {
    const visited = catalog(everywhere);
    for (const previous of spots) {
      for (let roll = 0; roll < 1; roll += 1 / spots.length) {
        const dealt = selectHidingSpot(visited, { previousSpotId: previous.id, random: () => roll });
        expect(dealt.ok && dealt.spot.id).not.toBe(previous.id);
      }
    }
    const only = [{ ...first, spots: [first.spots[0]!] }];
    const again = selectHidingSpot(visited, { settings: only, previousSpotId: first.spots[0]!.id });
    expect(again.ok && again.spot).toBe(first.spots[0]);
  });

  it("repeats under the same random and changes nothing", () => {
    const visited = catalog(everywhere);
    const before = JSON.stringify([visited, HIDING_SETTINGS]);
    const deal = () => selectHidingSpot(visited, { random: from(0.42) });
    expect(deal()).toEqual(deal());
    expect(JSON.stringify([visited, HIDING_SETTINGS])).toBe(before);
  });
});

describe("isTapOnSpot", () => {
  it("takes a generous circle around the peeking part", () => {
    const spot = first.spots[0]!;
    expect(isTapOnSpot(spot, { x: spot.x, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x, y: spot.y - spot.tapRadius - 0.01 })).toBe(false);
    expect(isTapOnSpot(spot, { x: Number.NaN, y: spot.y })).toBe(false);
  });
});

describe("spotPlacement", () => {
  const viewports = [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1080 },
    { width: 1000, height: 1000 },
  ];
  const figures = [undefined, { width: 300, height: 900 }, { width: 900, height: 300 }, { width: 700, height: 800 }];
  const corners: HidingSpot[] = [0, 1].flatMap((x) =>
    [0, 1].flatMap((y) =>
      (["top", "left", "right"] as const).map((peek) => ({ ...first.spots[0]!, id: `${x}${y}${peek}`, x, y, peek })),
    ),
  );

  it("stays in frame with a generous tap box, cropped portrait or landscape, whatever the shape", () => {
    for (const viewport of viewports) {
      for (const figure of figures) {
        for (const spot of [...spots, ...corners]) {
          const at = spotPlacement(spot, viewport, figure);
          expect(at.visible).toBe(true);
          for (const box of [at, at.shown, at.tap]) inside(box);
          expect(at.tap.width).toBeGreaterThanOrEqual(0.16);
          expect(at.tap.height).toBeGreaterThanOrEqual(0.16);
          // The painting still covers the screen.
          expect(at.painting.left).toBeLessThanOrEqual(0);
          expect(at.painting.top).toBeLessThanOrEqual(0);
          expect(at.painting.left + at.painting.width).toBeGreaterThanOrEqual(1 - 1e-9);
          expect(at.painting.top + at.painting.height).toBeGreaterThanOrEqual(1 - 1e-9);
        }
      }
    }
  });

  it("keeps each authored buddy on its painted edge, unstretched, its peek under the tap", () => {
    for (const viewport of viewports) {
      for (const spot of spots) {
        const edges = figures.map((figure) => {
          const at = spotPlacement(spot, viewport, figure);
          const shape = figure ? figure.width / figure.height : 1;
          expect((at.width * viewport.width) / (at.height * viewport.height)).toBeCloseTo(shape);

          const share = spot.peek === "top" ? at.shown.height / at.height : at.shown.width / at.width;
          expect(share).toBeCloseTo(1 - spot.occlusion);

          // Back on the painting: the middle of what shows is a hit.
          const middle = {
            x: (at.shown.left + at.shown.width / 2 - at.painting.left) / at.painting.width,
            y: (at.shown.top + at.shown.height / 2 - at.painting.top) / at.painting.height,
          };
          expect(isTapOnSpot(spot, middle)).toBe(true);
          const x = at.shown.left + at.shown.width / 2;
          const y = at.shown.top + at.shown.height / 2;
          expect(x >= at.tap.left && x <= at.tap.left + at.tap.width).toBe(true);
          expect(y >= at.tap.top && y <= at.tap.top + at.tap.height).toBe(true);

          const edge =
            spot.peek === "top"
              ? at.shown.top + at.shown.height - at.painting.top
              : (spot.peek === "right" ? at.shown.left : at.shown.left + at.shown.width) - at.painting.left;
          return edge / (spot.peek === "top" ? at.painting.height : at.painting.width);
        });
        for (const edge of edges) expect(edge).toBeCloseTo(edges[0]!);
      }
    }
  });

  it("moves a portrait crop only for a spot it would cut off", () => {
    const phone = { width: 390, height: 844 };
    const centre = spots.find((spot) => spot.x === 0.5)!;
    const painting = spotPlacement(centre, phone).painting;
    expect(painting.left).toBeCloseTo((1 - painting.width) / 2);
    const edge = spots.find((spot) => spot.x < 0.2)!;
    expect(spotPlacement(edge, phone).painting.left).toBeGreaterThan(painting.left);
  });

  it("draws nothing for a screen or a spot it cannot place", () => {
    expect(spotPlacement(spots[0]!, { width: 0, height: 800 }).visible).toBe(false);
    expect(spotPlacement({ ...spots[0]!, x: Number.NaN }, viewports[0]!).visible).toBe(false);
  });
});
