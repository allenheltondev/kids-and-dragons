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

const rel = (c: string, h: string, extra: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: c, name: c, art: `${c}.webp` },
  habitat: { id: h, name: h, art: `${h}.webp` },
  explanation: `${c} lives in ${h}.`,
  ...extra,
});
const three = [rel("c1", "h1"), rel("c2", "h2"), rel("c3", "h3")];
const deal = (r: HabitatRelationship[], pairs?: number) => {
  const d = dealHabitatConcentration(r, { pairs, random: () => 0.3 });
  if (!d.ok) throw new Error("no deal");
  return d.state;
};

describe("habitat pairs", () => {
  it("keeps valid relationships", () => {
    expect(unambiguousHabitatPairs(three)).toHaveLength(3);
    expect(habitatModeAvailable(three)).toBe(true);
  });
  it("excludes two creatures sharing a home, both of them", () => {
    const set = [rel("c1", "h1"), rel("c2", "h1"), rel("c3", "h3")];
    expect(unambiguousHabitatPairs(set).map((r) => r.creature.id)).toEqual(["c3"]);
    expect(habitatModeAvailable(set)).toBe(false);
  });
  it("excludes locked, blank, artless and art-colliding relationships", () => {
    expect(unambiguousHabitatPairs([rel("c1", "h1", { habitatDiscovered: false })])).toEqual([]);
    expect(unambiguousHabitatPairs([rel("c1", "h1", { creatureDiscovered: false })])).toEqual([]);
    expect(unambiguousHabitatPairs([rel("c1", "h1", { explanation: "  " })])).toEqual([]);
    const noArt = rel("c1", "h1");
    noArt.habitat.art = null;
    expect(unambiguousHabitatPairs([noArt])).toEqual([]);
    const clash = rel("c2", "h2");
    clash.creature.art = "c1.webp";
    expect(unambiguousHabitatPairs([rel("c1", "h1"), clash])).toEqual([]);
  });
  it("does not mutate input", () => {
    const copy = JSON.stringify(three);
    deal(three);
    expect(JSON.stringify(three)).toBe(copy);
  });
});

describe("dealing", () => {
  it("defaults to 3 pairs, or 2 when only 2 exist", () => {
    expect(deal([...three, rel("c4", "h4")]).cards).toHaveLength(6);
    expect(deal(three.slice(0, 2)).cards).toHaveLength(4);
  });
  it("refuses rather than pad or cap", () => {
    expect(dealHabitatConcentration(three, { pairs: 4 })).toEqual({ ok: false, reason: "too-few-pairs", needed: 4, have: 3 });
    expect(dealHabitatConcentration(three.slice(0, 1))).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 1 });
  });
  it("explains the rule without naming a creature", () => {
    const { rule } = deal(three);
    expect(rule).toMatch(/home/);
    expect(rule).not.toMatch(/c1|c2|c3/);
  });
});

describe("play", () => {
  const find = (s: ReturnType<typeof deal>, pairId: string, side: string) =>
    s.cards.findIndex((c) => c.pairId === pairId && c.side === side);
  it("matches a creature with its home and then explains", () => {
    let s = deal(three);
    const id = s.cards[0]!.pairId;
    expect(habitatMatchExplanation(s, id)).toBeNull();
    s = flipHabitatConcentration(s, find(s, id, "creature"));
    s = flipHabitatConcentration(s, find(s, id, "habitat"));
    expect(s.matched).toEqual([id]);
    expect(habitatMatchExplanation(s, id)).toMatch(/lives in/);
  });
  it("ignores double taps, matched taps and a third flip; mismatch holds until settle", () => {
    let s = deal(three);
    const [a, b] = [s.cards.findIndex((c) => c.pairId !== s.cards[0]!.pairId), 0];
    s = flipHabitatConcentration(s, b);
    expect(flipHabitatConcentration(s, b)).toBe(s);
    s = flipHabitatConcentration(s, a);
    expect(s.phase).toBe("comparing");
    const third = s.cards.findIndex((_, i) => !s.faceUp.includes(i));
    expect(flipHabitatConcentration(s, third)).toBe(s);
    s = settleHabitatConcentration(s);
    expect(s.faceUp).toEqual([]);
    expect(s.matched).toEqual([]);
  });
  it("a fresh deal after a partial round carries no state", () => {
    let s = deal(three);
    s = flipHabitatConcentration(s, 0);
    const fresh = deal(three);
    expect(fresh.faceUp).toEqual([]);
    expect(fresh.matched).toEqual([]);
  });
});
