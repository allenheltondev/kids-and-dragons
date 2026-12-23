import { describe, expect, it } from "vitest";
import fieldGuide from "../../../../content/field-guide.json";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
} from "./hiding-spots";

const entry = (id: string, extra: Partial<CampGameEntry> = {}): CampGameEntry => ({
  id, kind: "friend", name: id, art: `/assets/${id}.png`, source: "crew", ...extra,
});
function catalog(settings: string[], friends: CampGameEntry[]): CampGameCatalog {
  return {
    heroId: "h", crewId: null, crewName: "C", creatures: [], characters: [],
    settings: settings.map((id) => entry(id, { kind: "setting", source: "household" })),
    friends, buddy: friends.find((f) => f.isBuddy) ?? null,
    campPieces: [], visibleCampPieces: [], items: [], pictures: [],
  };
}
const clone = (): HidingSetting[] => JSON.parse(JSON.stringify(HIDING_SETTINGS));
const codes = (s: HidingSetting[], known?: string[]) => validateHidingSpots(s, known).errors.map((e) => e.code);

describe("authored hiding spots", () => {
  it("are valid and use real Field Guide places and art", () => {
    expect(validateHidingSpots()).toEqual({ ok: true, errors: [] });
    const entries = (fieldGuide as unknown as { entries: Record<string, { art?: string }> }).entries;
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const s of HIDING_SETTINGS) {
      expect(entries[s.settingId]?.art).toBe(s.art);
      expect(s.spots.length).toBeGreaterThanOrEqual(3);
    }
    expect(validateHidingSpots(HIDING_SETTINGS, Object.keys(entries)).ok).toBe(true);
  });

  it("reports each kind of bad data", () => {
    const s = clone();
    s[0]!.spots[0]!.x = 1.5;
    s[0]!.spots[1]!.y = NaN;
    s[0]!.spots[2]!.tapRadius = 0.01;
    s[1]!.spots[0]!.occlusion = 0.1;
    s[1]!.spots[1]!.occlusion = 0.95;
    s[1]!.spots[2]!.id = s[0]!.spots[0]!.id;
    s[1]!.spots[2]!.label = "";
    s[1]!.art = "";
    expect(codes(s)).toEqual(
      expect.arrayContaining(["bad-coordinate", "tap-too-small", "occlusion-out-of-range", "duplicate-spot", "missing-label", "missing-art"]),
    );
    expect(codes(s.slice(0, 1))).toContain("too-few-settings");
    const few = clone();
    few[0]!.spots.pop();
    expect(validateHidingSpots(few).errors).toContainEqual({ code: "too-few-spots", settingId: few[0]!.settingId });
    expect(codes(clone(), ["biome.plains"])).toContain("missing-setting");
    expect(validateHidingSpots(clone(), ["biome.plains"]).errors.some((e) => e.settingId === "biome.enchanted_woods")).toBe(true);
  });
});

describe("selectHidingSpot", () => {
  const friends = [entry("pip"), entry("fern", { isBuddy: true }), entry("moss")];
  const cat = catalog(["biome.enchanted_woods", "biome.not-authored"], friends);

  it("uses only visited authored settings and prefers the buddy", () => {
    for (const r of [0, 0.4, 0.99]) {
      const got = selectHidingSpot(cat, { random: () => r });
      expect(got.ok && got.setting.settingId).toBe("biome.enchanted_woods");
      expect(got.ok && got.friend.id).toBe("fern");
    }
  });

  it("honours friendId only for crew members", () => {
    const a = selectHidingSpot(cat, { friendId: "moss" });
    expect(a.ok && a.friend.id).toBe("moss");
    const b = selectHidingSpot(cat, { friendId: "stranger" });
    expect(b.ok && b.friend.id).toBe("fern");
  });

  it("avoids the previous spot and is deterministic", () => {
    for (const r of [0, 0.2, 0.5, 0.99]) {
      const got = selectHidingSpot(cat, { random: () => r, previousSpotId: "woods-old-trunk" });
      expect(got.ok && got.spot.id).not.toBe("woods-old-trunk");
      expect(selectHidingSpot(cat, { random: () => r })).toEqual(selectHidingSpot(cat, { random: () => r }));
    }
    const one: HidingSetting[] = clone();
    one[0]!.spots = [one[0]!.spots[0]!];
    const only = selectHidingSpot(cat, { settings: one, previousSpotId: one[0]!.spots[0]!.id });
    expect(only.ok && only.spot.id).toBe(one[0]!.spots[0]!.id);
  });

  it("refuses without a visited setting or a friend, and leaves the catalog alone", () => {
    expect(selectHidingSpot(catalog([], friends))).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(catalog(["biome.plains"], []))).toEqual({ ok: false, reason: "no-friend" });
    const before = JSON.stringify(cat);
    selectHidingSpot(cat);
    expect(JSON.stringify(cat)).toBe(before);
  });
});

describe("tap and placement", () => {
  const inFrame = (b: { left: number; top: number; width: number; height: number }) => {
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.top).toBeGreaterThanOrEqual(0);
    expect(b.left + b.width).toBeLessThanOrEqual(1 + 1e-9);
    expect(b.top + b.height).toBeLessThanOrEqual(1 + 1e-9);
  };
  const spots = HIDING_SETTINGS.flatMap((s) => s.spots);

  it("taps within the radius count", () => {
    const s = spots[0]!;
    expect(isTapOnSpot(s, { x: s.x + s.tapRadius * 0.9, y: s.y })).toBe(true);
    expect(isTapOnSpot(s, { x: s.x + s.tapRadius * 1.2, y: s.y })).toBe(false);
    expect(isTapOnSpot(s, { x: NaN, y: 0 })).toBe(false);
  });

  it("keeps friend and tap box in frame for portrait and landscape crops and figure shapes", () => {
    const viewports = [{ width: 390, height: 844 }, { width: 1920, height: 1080 }, { width: 800, height: 800 }];
    const figures = [{ width: 1, height: 1 }, { width: 1, height: 3 }, { width: 4, height: 1 }, undefined];
    for (const spot of spots) for (const vp of viewports) for (const fig of figures) for (const aspect of [1, 1.5, 0.6]) {
      const p = spotPlacement(spot, vp, fig, aspect);
      inFrame(p);
      inFrame(p.tap);
      expect(p.tap.width).toBeGreaterThanOrEqual(0.16 - 1e-9);
      expect(p.tap.height).toBeGreaterThanOrEqual(0.16 - 1e-9);
    }
  });

  it("flags a spot cropped out of a narrow portrait view", () => {
    const edge = { ...spots[0]!, x: 0.02 };
    expect(spotPlacement(edge, { width: 390, height: 844 }, undefined, 1.5).visible).toBe(false);
    expect(spotPlacement(edge, { width: 1920, height: 1080 }, undefined, 1.5).visible).toBe(true);
  });
});
