import { describe, expect, it } from "vitest";
import { buildWhoAmIRound, WHO_AM_I_CLUES } from "./who-am-i";
const creatures = [
  { id: "creature.bone_crawler", name: "Bone Crawler", art: "/bone.png" },
  { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/wolf.png" },
  { id: "creature.cloud_whale", name: "Cloud Whale", art: "/whale.png" },
];
describe("who am i (#808)", () => {
  it("builds a fair round from early discoveries", () => {
    const r = buildWhoAmIRound({ creatures, random: () => 0 });
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.choices.filter((c) => c.id === r.targetId)).toHaveLength(1);
      expect(r.clues.join(" ").toLowerCase()).not.toContain("bone"); }
  });
  it("refuses too few finds; curated clues cover early creatures", () => {
    expect(buildWhoAmIRound({ creatures: creatures.slice(0, 1) })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(Object.keys(WHO_AM_I_CLUES).length).toBeGreaterThanOrEqual(8);
  });
});
