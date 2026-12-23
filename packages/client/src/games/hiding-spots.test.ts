import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { FieldGuide } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";
import {
  HIDING_SETTINGS,
  isTapOnSpot,
  selectHidingSpot,
  spotPlacement,
  validateHidingSpots,
  type HidingSetting,
} from "./hiding-spots";

const guide = JSON.parse(readFileSync(new URL("../../../../content/field-guide.json", import.meta.url), "utf8")) as FieldGuide;
const placeIds = Object.values(guide.entries).filter((e) => e.category === "places").map((e) => e.id);
const clone = (): HidingSetting[] => JSON.parse(JSON.stringify(HIDING_SETTINGS));

function visited(ids: string[], buddy: string | null = "b") {
  const fieldGuide = Object.fromEntries(ids.map((id) => [id, { firstFoundBy: "p", foundAt: "2026-01-01T00:00:00Z" }]));
  return campGameCatalog(
    {
      heroes: [{ id: "h", name: "H", inventory: [] }],
      fieldGuide,
      camp: {
        crews: [{
          crew: null, name: "C", camp: { placed: {}, owned: [], grownBy: [], frameStage: 1 },
          friends: ["a", "b", "c"].map((id) => ({ id, name: id, figure: `entities/${id}`, reactions: [], source: "" })),
        }],
        kits: { h: { buddies: buddy ? { "": buddy } : {} } },
      },
    } as never,
    { fieldGuide: guide },
  );
}
const seq = (...n: number[]) => { let i = 0; return () => n[i++ % n.length]!; };

describe("authored spots", () => {
  it("are valid and use real field-guide places and art", () => {
    expect(validateHidingSpots(HIDING_SETTINGS, placeIds)).toEqual({ ok: true, errors: [] });
    for (const s of HIDING_SETTINGS) expect(guide.entries[s.settingId]?.art).toBe(s.art);
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
  });

  it("reports each kind of bad data", () => {
    const codes = (m: (s: HidingSetting[]) => void, known?: string[]) => {
      const s = clone(); m(s);
      return validateHidingSpots(s, known).errors.map((e) => e.code);
    };
    expect(codes((s) => s.splice(1))).toContain("too-few-settings");
    expect(codes((s) => s[0]!.spots.pop())).toContain("too-few-spots");
    expect(codes((s) => { s[0]!.spots[0]!.x = 1.2; })).toContain("bad-coordinate");
    expect(codes((s) => { s[0]!.spots[0]!.y = NaN; })).toContain("bad-coordinate");
    expect(codes((s) => { s[0]!.spots[0]!.tapRadius = 0.05; })).toContain("tap-too-small");
    expect(codes((s) => { s[0]!.spots[0]!.occlusion = 0.95; })).toContain("occlusion-out-of-range");
    expect(codes((s) => { s[0]!.spots[0]!.occlusion = 0.1; })).toContain("occlusion-out-of-range");
    expect(codes((s) => { s[0]!.spots[1]!.id = s[0]!.spots[0]!.id; })).toContain("duplicate-spot");
    expect(codes(() => {}, ["biome.plains"])).toContain("missing-setting");
    expect(codes((s) => { s[0]!.art = ""; })).toContain("missing-art");
    expect(codes((s) => { s[0]!.spots[0]!.label = " "; })).toContain("missing-label");
    const e = validateHidingSpots(clone().map((s, i) => (i ? s : { ...s, spots: [{ ...s.spots[0]!, x: -1 }, ...s.spots.slice(1)] })));
    expect(e.ok).toBe(false);
    expect(e.errors[0]).toMatchObject({ code: "bad-coordinate", spotId: HIDING_SETTINGS[0]!.spots[0]!.id });
  });
});

describe("selectHidingSpot", () => {
  it("needs a visited authored setting and a friend", () => {
    expect(selectHidingSpot(visited([]))).toEqual({ ok: false, reason: "no-visited-setting" });
    expect(selectHidingSpot(visited(["place.not-authored"]))).toEqual({ ok: false, reason: "no-visited-setting" });
    const none = campGameCatalog({ fieldGuide: { "biome.plains": {} } } as never, { fieldGuide: guide });
    expect(selectHidingSpot(none)).toEqual({ ok: false, reason: "no-friend" });
  });

  it("uses only visited settings, prefers the buddy, and is deterministic", () => {
    const catalog = visited(["biome.plains"]);
    const before = JSON.stringify(catalog);
    for (const r of [0, 0.4, 0.99]) {
      const out = selectHidingSpot(catalog, { random: () => r });
      expect(out).toMatchObject({ ok: true, setting: { settingId: "biome.plains" }, friend: { id: "b" } });
    }
    const a = selectHidingSpot(catalog, { random: seq(0.5, 0.2) });
    expect(selectHidingSpot(catalog, { random: seq(0.5, 0.2) })).toEqual(a);
    expect(JSON.stringify(catalog)).toBe(before);
  });

  it("honours friendId only for a crew friend, and falls back to any friend without a buddy", () => {
    const catalog = visited(["biome.plains"]);
    expect(selectHidingSpot(catalog, { friendId: "c" })).toMatchObject({ friend: { id: "c" } });
    expect(selectHidingSpot(catalog, { friendId: "stranger" })).toMatchObject({ friend: { id: "b" } });
    expect(selectHidingSpot(visited(["biome.plains"], null), { random: seq(0, 0.99) })).toMatchObject({ friend: { id: "c" } });
  });

  it("avoids the previous spot when there are alternatives", () => {
    const catalog = visited(["biome.plains", "biome.enchanted_woods"]);
    for (const spot of HIDING_SETTINGS.flatMap((s) => s.spots)) {
      for (const r of [0, 0.3, 0.6, 0.99]) {
        const out = selectHidingSpot(catalog, { previousSpotId: spot.id, random: () => r });
        if (out.ok && ["biome.plains", "biome.enchanted_woods"].includes(out.setting.settingId)) expect(out.spot.id).not.toBe(spot.id);
      }
    }
    const one: HidingSetting[] = [{ ...clone()[2]!, spots: clone()[2]!.spots.slice(0, 1) }];
    const only = selectHidingSpot(catalog, { settings: one, previousSpotId: one[0]!.spots[0]!.id });
    expect(only).toMatchObject({ ok: true, spot: { id: one[0]!.spots[0]!.id } });
  });
});

describe("tap and placement", () => {
  const spot = HIDING_SETTINGS[0]!.spots[0]!;
  it("accepts taps near the spot only", () => {
    expect(isTapOnSpot(spot, { x: spot.x, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x + 0.08, y: spot.y })).toBe(true);
    expect(isTapOnSpot(spot, { x: spot.x + 0.5, y: spot.y })).toBe(false);
    expect(isTapOnSpot(spot, { x: NaN, y: 0 })).toBe(false);
  });

  const viewports = [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }, { width: 600, height: 600 }];
  const figures = [undefined, { width: 100, height: 100 }, { width: 40, height: 200 }, { width: 300, height: 60 }];
  it("stays in frame with a generous tap box for every crop, figure shape and spot", () => {
    for (const vp of viewports) for (const fig of figures) for (const aspect of [0.5625, 1, 1.5, 2]) {
      for (const s of HIDING_SETTINGS.flatMap((x) => x.spots)) {
        const p = spotPlacement(s, vp, fig, aspect);
        for (const b of [p, p.tap]) {
          expect(b.width).toBeGreaterThan(0);
          expect(b.height).toBeGreaterThan(0);
          expect(b.left).toBeGreaterThanOrEqual(0);
          expect(b.top).toBeGreaterThanOrEqual(0);
          expect(b.left + b.width).toBeLessThanOrEqual(vp.width + 1e-6);
          expect(b.top + b.height).toBeLessThanOrEqual(vp.height + 1e-6);
        }
        const short = Math.min(vp.width, vp.height);
        expect(p.tap.width).toBeGreaterThanOrEqual(0.16 * short - 1e-6);
        expect(p.tap.height).toBeGreaterThanOrEqual(0.16 * short - 1e-6);
      }
    }
  });

  it("follows the crop: the same spot moves between portrait and landscape", () => {
    const portrait = spotPlacement(spot, viewports[0]!, undefined, 1.5);
    const landscape = spotPlacement(spot, viewports[1]!, undefined, 1.5);
    expect(portrait.left).not.toBeCloseTo(landscape.left);
    expect(spotPlacement({ ...spot, x: 0.02 }, viewports[0]!, undefined, 2).visible).toBe(false);
  });

  it("shapes the peek by the figure and shows more when less is hidden", () => {
    const tall = spotPlacement(spot, viewports[2]!, { width: 40, height: 200 });
    const wide = spotPlacement(spot, viewports[2]!, { width: 300, height: 60 });
    expect(wide.width / wide.height).toBeGreaterThan(tall.width / tall.height);
    const less = spotPlacement({ ...spot, occlusion: 0.3 }, viewports[2]!, { width: 100, height: 100 });
    const more = spotPlacement({ ...spot, occlusion: 0.9 }, viewports[2]!, { width: 100, height: 100 });
    expect(less.height).toBeGreaterThan(more.height);
  });
});
