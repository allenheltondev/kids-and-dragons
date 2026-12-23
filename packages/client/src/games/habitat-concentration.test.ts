import { describe, expect, it } from "vitest";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  habitatModeAvailable,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatRelationship,
} from "./habitat-concentration";

const rel = (n: number, over: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `c${n}`, name: `Creature ${n}`, art: `/c${n}.png` },
  habitat: { id: `h${n}`, name: `Home ${n}`, art: `/h${n}.png` },
  explanation: `Creature ${n} lives at home ${n}.`,
  ...over,
});
const rels = (n: number) => Array.from({ length: n }, (_, i) => rel(i));
const deal = (r: HabitatRelationship[], pairs?: number) => {
  const d = dealHabitatConcentration(r, { pairs, random: () => 0.3 });
  if (!d.ok) throw new Error("no deal");
  return d.state;
};
const at = (s: ReturnType<typeof deal>, id: string, side: string) =>
  s.cards.findIndex((c) => c.pairId === id && c.side === side);

describe("habitat boards", () => {
  it("deals 3 pairs by default and 2 when only 2 exist", () => {
    expect(deal(rels(5)).cards).toHaveLength(6);
    expect(deal(rels(2)).cards).toHaveLength(4);
  });
  it("excludes creatures sharing a home, both of them", () => {
    const r = [rel(0), rel(1), rel(2, { habitat: { id: "h1", name: "Home 1", art: "/h1.png" } })];
    expect(unambiguousHabitatPairs(r).map((x) => x.creature.id)).toEqual(["c0"]);
    expect(habitatModeAvailable(r)).toBe(false);
  });
  it("excludes art collisions, blank explanations, missing art and locked homes", () => {
    const r = [
      rel(0),
      rel(1),
      rel(2, { explanation: "  " }),
      rel(3, { habitat: { id: "h3", name: "x", art: null } }),
      rel(4, { habitatDiscovered: false }),
      rel(5, { creatureDiscovered: false }),
      rel(6, { creature: { id: "c6", name: "x", art: "/c0.png" } }),
    ];
    expect(unambiguousHabitatPairs(r).map((x) => x.creature.id)).toEqual(["c1"]);
  });
  it("refuses rather than padding", () => {
    const d = dealHabitatConcentration(rels(3), { pairs: 4 });
    expect(d).toEqual({ ok: false, reason: "too-few-pairs", needed: 4, have: 3 });
    expect(dealHabitatConcentration(rels(1))).toMatchObject({ ok: false, needed: 2, have: 1 });
  });
  it("does not mutate input", () => {
    const r = rels(4);
    const copy = JSON.stringify(r);
    deal(r);
    expect(JSON.stringify(r)).toBe(copy);
  });
  it("states the rule without naming a creature", () => {
    const s = deal(rels(3));
    expect(s.rule).not.toMatch(/Creature \d/);
  });
});

describe("habitat play", () => {
  it("matches, explains only after the match, and ignores bad taps", () => {
    let s = deal(rels(3));
    const a = at(s, "c0", "creature");
    const b = at(s, "c0", "habitat");
    expect(habitatMatchExplanation(s, "c0")).toBeNull();
    s = flipHabitatConcentration(s, a);
    expect(flipHabitatConcentration(s, a)).toBe(s);
    s = flipHabitatConcentration(s, b);
    expect(s.matched).toEqual(["c0"]);
    expect(habitatMatchExplanation(s, "c0")).toBe("Creature 0 lives at home 0.");
    expect(flipHabitatConcentration(s, a)).toBe(s);
  });
  it("holds a mismatch until settle and blocks a third flip", () => {
    let s = deal(rels(3));
    s = flipHabitatConcentration(s, at(s, "c0", "creature"));
    s = flipHabitatConcentration(s, at(s, "c1", "habitat"));
    expect(s.phase).toBe("comparing");
    expect(flipHabitatConcentration(s, at(s, "c2", "creature"))).toBe(s);
    s = settleHabitatConcentration(s);
    expect(s.faceUp).toEqual([]);
  });
  it("a fresh deal after a partial round carries no state", () => {
    let s = deal(rels(3));
    s = flipHabitatConcentration(s, 0);
    const fresh = deal(rels(3));
    expect(fresh.faceUp).toEqual([]);
    expect(fresh.matched).toEqual([]);
  });
  it("wins when all pairs match", () => {
    let s = deal(rels(2));
    for (const id of ["c0", "c1"]) {
      s = flipHabitatConcentration(s, at(s, id, "creature"));
      s = flipHabitatConcentration(s, at(s, id, "habitat"));
    }
    expect(s.phase).toBe("won");
  });
});
