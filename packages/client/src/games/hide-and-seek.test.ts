import { describe, expect, it } from "vitest";
import { HIDING_SETTINGS } from "./hiding-spots";
import { requestHint, seekerView, startHideAndSeek, tapHideAndSeek } from "./hide-and-seek";
const spot = HIDING_SETTINGS[0]!.spots[0]!;
const start = () => { const r = startHideAndSeek({ setting: { id: "biome.enchanted_woods", name: "Woods", art: "/w.png" },
  friend: { id: "bun", name: "Bun", art: "/bun.png" }, spot }); if (!r.ok) throw new Error(r.reason); return r.state; };
describe("hide and seek (#806)", () => {
  it("miss is gentle, hit reveals, view hides spot until then", () => {
    let s = start(); expect(seekerView(s).revealedSpot).toBeNull();
    s = tapHideAndSeek(s, { x: 0.99, y: 0.05 }); expect(s).toMatchObject({ phase: "searching", misses: 1 });
    s = tapHideAndSeek(s, { x: spot.x, y: spot.y }); expect(s.phase).toBe("found");
    expect(seekerView(s).revealedSpot?.id).toBe(spot.id);
  });
  it("hints narrow first, then point", () => {
    let s = requestHint(start()); expect(seekerView(s).hintArea).toBe(spot.area);
    expect(seekerView(s).revealedSpot).toBeNull();
    s = requestHint(s); expect(seekerView(s).revealedSpot?.id).toBe(spot.id);
  });
});
