import { describe, expect, it } from "vitest";
import field from "../../../../content/field-guide.json";
import { campGameCatalog } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
} from "./hiding-spots";

const entries = (field as unknown as { entries: Record<string, { art: string; category: string }> }).entries;
const catalog = (visited: string[], friends: string[], buddy?: string) =>
  ({
    settings: visited.map((id) => ({ id, kind: "setting", name: id, art: null, source: "household" })),
    friends: friends.map((id) => ({ id, kind: "friend", name: id, art: "/x.png", source: "crew", isBuddy: id === buddy })),
    buddy: buddy ? { id: buddy } : null,
  }) as unknown as Parameters<typeof selectHidingSpot>[0];

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };

describe("authored hiding spots", () => {
  it("are valid against the Field Guide places and their art", () => {
    const places = Object.values(entries).filter((e) => e.category === "places");
    expect(places.length).toBeGreaterThan(0);
    expect(validateHidingSpots(HIDING_SETTINGS, Object.keys(entries))).toEqual({ ok: true, errors: [] });
    for (const s of HIDING_SETTINGS) expect(entries[s.settingId]?.art).toBe(s.art);
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    for (const s of HIDING_SETTINGS) expect(s.spots.length).toBeGreaterThanOrEqual(3);
  });

  it("reports bad data", () => {
    const base = (): HidingSetting[] => JSON.parse(JSON.stringify(HIDING_SETTINGS));
    const codes = (s: HidingSetting[], known?: string[]) => validateHidingSpots(s, known).errors.map((e) => e.code);
    expect(codes(base().slice(0, 1))).toContain("too-few-settings");
    let s = base(); s[0]!.spots.pop();
    expect(codes(s)).toContain("too-few-spots");
    s = base(); s[0]!.spots[0]!.x = 1.2;
    expect(codes(s)).toContain("bad-coordinate");
    s = base(); s[0]!.spots[0]!.y = Number.NaN;
    expect(codes(s)).toContain("bad-coordinate");
    s = base(); s[0]!.spots[0]!.tapRadius = 0.05;
    expect(codes(s)).toContain("tap-too-small");
    s = base(); s[0]!.spots[0]!.occlusion = 0.95;
    expect(codes(s)).toContain("occlusion-out-of-range");
    s = base(); s[0]!.spots[1]!.id = s[0]!.spots[0]!.id;
    expect(codes(s)).toContain("duplicate-spot");
    s = base(); s[0]!.art = "";
    expect(codes(s)).toContain("missing-art");
    s = base(); s[0]!.spots[0]!.label = " ";
    expect(codes(s)).toContain("missing-label");
    const missing = validateHidingSpots(base(), ["biome.plains"]);
    expect(missing.ok).toBe(false);
    expect(missing.errors).toContainEqual({ code: "missing-setting", settingId: "biome.enchanted_woods" });
  });
});

describe("selectHidingSpot", () => {
  const visited = ["biome.enchanted_woods", "biome.unauthored"];
  it("uses only visited authored settings", () => {
    for (const r of [0, 0.5, 0.99]) {
      const out = selectHidingSpot(catalog(visited, ["pip"]), { random: () => r });
      expect(out.ok && out.setting.settingId).toBe("biome.enchanted_woods");
    }
    expect(selectHidingSpot(catalog(["biome.unauthored"], ["pip"]))).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(catalog(visited, []))).toEqual({ ok: false, reason: "no-friend" });
  });
  it("prefers the buddy and honours friendId only for the crew", () => {
    const c = catalog(visited, ["pip", "fern"], "fern");
    expect(selectHidingSpot(c, { random: () => 0 })).toMatchObject({ friend: { id: "fern" } });
    expect(selectHidingSpot(c, { friendId: "pip" })).toMatchObject({ friend: { id: "pip" } });
    expect(selectHidingSpot(c, { friendId: "stranger" })).toMatchObject({ friend: { id: "fern" } });
    expect(selectHidingSpot(catalog(visited, ["pip", "fern"]), { random: () => 0.9 })).toMatchObject({ friend: { id: "fern" } });
  });
  it("avoids the previous spot, and is deterministic", () => {
    const c = catalog(visited, ["pip"]);
    for (const spot of HIDING_SETTINGS[0]!.spots) {
      for (const r of [0, 0.4, 0.99]) {
        const out = selectHidingSpot(c, { random: () => r, previousSpotId: spot.id });
        expect(out.ok && out.spot.id).not.toBe(spot.id);
      }
    }
    const a = selectHidingSpot(c, { random: seq(0.3, 0.6) });
    expect(selectHidingSpot(c, { random: seq(0.3, 0.6) })).toEqual(a);
  });
  it("repeats the only spot when nothing else exists", () => {
    const one: HidingSetting[] = [{ ...HIDING_SETTINGS[0]!, spots: [HIDING_SETTINGS[0]!.spots[0]!] }];
    const out = selectHidingSpot(catalog(visited, ["pip"]), { settings: one, previousSpotId: one[0]!.spots[0]!.id });
    expect(out.ok && out.spot.id).toBe(one[0]!.spots[0]!.id);
  });
  it("does not mutate the catalog and reads a real catalog", () => {
    const c = catalog(visited, ["pip"]);
    const before = JSON.stringify(c);
    selectHidingSpot(c);
    expect(JSON.stringify(c)).toBe(before);
    const real = campGameCatalog({} as never);
    expect(selectHidingSpot(real)).toEqual({ ok: false, reason: "no-visited-setting" });
  });
});

describe("tap and placement", () => {
  const spot = HIDING_SETTINGS[0]!.spots[0]!;
  it("taps within a generous radius", () => {
    expect(isTapOnSpot(spot, { x: spot.x, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x + spot.tapRadius * 0.9, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x + 0.4, y: spot.y })).toBe(false);
    expect(isTapOnSpot({ ...spot, tapRadius: 0 }, { x: spot.x + 0.07, y: spot.y })).toBe(true);
  });
  const viewports = [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }, { width: 600, height: 600 }];
  const figures = [undefined, { aspect: 0.4 }, { aspect: 3 }, { width: 100, height: 300 }];
  it("stays in frame with a big tap box in any crop and figure shape", () => {
    for (const s of HIDING_SETTINGS.flatMap((x) => x.spots)) {
      for (const v of viewports) for (const f of figures) for (const pa of [undefined, 0.75, 1.5, 2.4]) {
        const p = spotPlacement(s, v, f, pa);
        for (const b of [p, p.tap]) {
          expect(b.left).toBeGreaterThanOrEqual(0);
          expect(b.top).toBeGreaterThanOrEqual(0);
          expect(b.left + b.width).toBeLessThanOrEqual(1 + 1e-9);
          expect(b.top + b.height).toBeLessThanOrEqual(1 + 1e-9);
        }
        expect(p.tap.width).toBeGreaterThanOrEqual(0.16);
        expect(p.tap.height).toBeGreaterThanOrEqual(0.16);
        expect(p.width).toBeGreaterThan(0);
        expect(p.height).toBeGreaterThan(0);
      }
    }
  });
  it("shows less of the figure when more is hidden, and flags cropped-out spots", () => {
    const v = { width: 1280, height: 720 };
    expect(spotPlacement({ ...spot, occlusion: 0.8 }, v).height).toBeLessThan(spotPlacement({ ...spot, occlusion: 0.3 }, v).height);
    const edge = { ...spot, x: 0.02, y: 0.5 };
    expect(spotPlacement(edge, { width: 300, height: 800 }, undefined, 1.5).visible).toBe(false);
    expect(spotPlacement(edge, { width: 800, height: 300 }, undefined, 1.5).visible).toBe(true);
  });
  it("is pure", () => {
    const copy = JSON.stringify(spot);
    spotPlacement(spot, viewports[0]!);
    expect(JSON.stringify(spot)).toBe(copy);
  });
});
