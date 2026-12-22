import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS, selectHidingSpot, spotPlacement, validateHidingSpots } from "./hiding-spots";
const cat = { settings: [{ id: "biome.enchanted_woods", name: "Enchanted Woods", art: "/w.png" }],
  friends: [{ id: "bun", name: "Bun", art: "/bun.png" }], buddy: { id: "bun", name: "Bun", art: "/bun.png" } };
describe("hiding spots (#805)", () => {
  it("authored settings validate: >=2 settings, >=3 spots each", () => {
    expect(HIDING_SETTINGS.length).toBeGreaterThanOrEqual(2);
    expect(validateHidingSpots()).toEqual({ ok: true, errors: [] });
  });
  it("selects only visited settings and prefers the buddy", () => {
    const r = selectHidingSpot(cat, { random: () => 0 });
    expect(r.ok && r.friend.id).toBe("bun");
    expect(selectHidingSpot({ settings: [], friends: cat.friends })).toEqual({ ok: false, reason: "no-visited-setting" });
  });
  it("placement stays in frame in portrait and landscape", () => {
    const spot = HIDING_SETTINGS[0]!.spots[1]!;
    for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const p = spotPlacement(spot, vp);
      expect(p.tap.left).toBeGreaterThanOrEqual(0); expect(p.tap.left + p.tap.width).toBeLessThanOrEqual(1.001);
    }
  });
});
