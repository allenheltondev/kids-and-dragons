import { describe, expect, it } from "vitest";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  habitatModeAvailable,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatRelationship,
  type HabitatState,
} from "./habitat-concentration";
import { dealConcentration } from "./concentration";

const rel = (n: number, extra: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `c${n}`, name: `Creature ${n}`, art: `/c${n}.png` },
  habitat: { id: `h${n}`, name: `Home ${n}`, art: `/h${n}.png` },
  explanation: `Creature ${n} lives at home ${n}.`,
  ...extra,
});
const rels = (n: number) => Array.from({ length: n }, (_, i) => rel(i));
const state = (r: HabitatRelationship[], pairs?: number): HabitatState => {
  const d = dealHabitatConcentration(r, { pairs, random: () => 0.3 });
  if (!d.ok) throw new Error("no deal");
  return d.state;
};
const find = (s: HabitatState, pairId: string, side: string) =>
  s.cards.findIndex((c) => c.pairId === pairId && c.side === side);

describe("habitat pairs (#813)", () => {
  it("keeps valid relationships", () => {
    expect(unambiguousHabitatPairs(rels(3))).toHaveLength(3);
    expect(habitatModeAvailable(rels(2))).toBe(true);
    expect(habitatModeAvailable(rels(1))).toBe(false);
  });

  it("excludes two creatures sharing a home, both of them", () => {
    const shared = [rel(0), rel(1, { habitat: rel(0).habitat }), rel(2), rel(3)];
    expect(unambiguousHabitatPairs(shared).map((r) => r.creature.id)).toEqual(["c2", "c3"]);
    expect(habitatModeAvailable([rel(0), rel(1, { habitat: rel(0).habitat }), rel(2)])).toBe(false);
  });

  it("excludes a creature with two homes", () => {
    expect(unambiguousHabitatPairs([rel(0), rel(1, { creature: rel(0).creature }), rel(2)])).toHaveLength(1);
  });

  it("excludes locked homes, locked creatures, blank explanations and missing art", () => {
    const bad = [
      rel(0, { habitatDiscovered: false }),
      rel(1, { creatureDiscovered: false }),
      rel(2, { explanation: "  " }),
      rel(3, { creature: { id: "c3", name: "x", art: null } }),
      rel(4, { habitat: { id: "h4", name: "x", art: "" } }),
      rel(5, { creatureDiscovered: true, habitatDiscovered: true }),
    ];
    expect(unambiguousHabitatPairs(bad).map((r) => r.creature.id)).toEqual(["c5"]);
  });

  it("excludes art collisions between cards", () => {
    const r = [rel(0), rel(1, { habitat: { id: "h1", name: "x", art: "/c0.png" } }), rel(2), rel(3)];
    expect(unambiguousHabitatPairs(r).map((x) => x.creature.id)).toEqual(["c2", "c3"]);
  });
});

describe("dealing (#813)", () => {
  it("defaults to 3 pairs, or 2 when only 2 exist", () => {
    expect(state(rels(5)).cards).toHaveLength(6);
    expect(state(rels(2)).cards).toHaveLength(4);
  });

  it("refuses rather than pads or caps", () => {
    expect(dealHabitatConcentration(rels(1))).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 1 });
    expect(dealHabitatConcentration(rels(3), { pairs: 4 })).toEqual({ ok: false, reason: "too-few-pairs", needed: 4, have: 3 });
    expect(dealHabitatConcentration([rel(0), rel(1, { habitatDiscovered: false })], { pairs: 2 })).toMatchObject({ ok: false, have: 1 });
  });

  it("explains the rule without naming a creature", () => {
    const s = state(rels(3));
    expect(s.rule).toMatch(/home/);
    for (const r of rels(3)) expect(s.rule).not.toContain(r.creature.name);
  });

  it("keeps classic mode available when habitat pairs are lacking", () => {
    const classic = [0, 1, 2].map((n) => ({ id: `k${n}`, kind: "creature" as const, name: "n", art: `/k${n}.png`, source: "household" as const }));
    expect(habitatModeAvailable([rel(0)])).toBe(false);
    expect(dealConcentration(classic).ok).toBe(true);
  });

  it("does not mutate input", () => {
    const input = rels(4);
    const before = JSON.stringify(input);
    const s = state(input);
    const sb = JSON.stringify(s);
    flipHabitatConcentration(s, 0);
    expect(JSON.stringify(input)).toBe(before);
    expect(JSON.stringify(s)).toBe(sb);
  });
});

describe("playing (#813)", () => {
  it("matches a creature with its home and reveals the explanation only then", () => {
    const s = state(rels(3));
    const id = s.cards[0]!.pairId;
    expect(habitatMatchExplanation(s, id)).toBeNull();
    const a = flipHabitatConcentration(s, find(s, id, "creature"));
    expect(habitatMatchExplanation(a, id)).toBeNull();
    const m = flipHabitatConcentration(a, find(s, id, "habitat"));
    expect(m.matched).toEqual([id]);
    expect(habitatMatchExplanation(m, id)).toMatch(/lives at home/);
    expect(flipHabitatConcentration(m, find(s, id, "habitat"))).toBe(m);
  });

  it("holds mismatches, ignores extra flips and double taps, settles", () => {
    const s = state(rels(3));
    const [p, q] = [...new Set(s.cards.map((c) => c.pairId))] as [string, string];
    const i = find(s, p, "creature");
    const one = flipHabitatConcentration(s, i);
    expect(flipHabitatConcentration(one, i)).toBe(one);
    const j = find(s, q, "habitat");
    const cmp = flipHabitatConcentration(one, j);
    expect(cmp.faceUp).toEqual([i, j]);
    const third = s.cards.findIndex((_, k) => k !== i && k !== j);
    expect(flipHabitatConcentration(cmp, third)).toBe(cmp);
    const settled = settleHabitatConcentration(cmp);
    expect(settled).toMatchObject({ faceUp: [], matched: [] });
    expect(habitatMatchExplanation(settled, p)).toBeNull();
  });

  it("starts fresh after a partial round when switching modes", () => {
    const rs = rels(4);
    let s = state(rs);
    const id = s.cards[0]!.pairId;
    s = flipHabitatConcentration(flipHabitatConcentration(s, find(s, id, "creature")), find(s, id, "habitat"));
    s = flipHabitatConcentration(s, s.cards.findIndex((c) => c.pairId !== id));
    expect(s.matched).toHaveLength(1);
    const fresh = state(rs);
    expect(fresh).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });

  it("wins when all pairs are matched", () => {
    let s = state(rels(2));
    for (const id of new Set(s.cards.map((c) => c.pairId))) {
      s = flipHabitatConcentration(flipHabitatConcentration(s, find(s, id, "creature")), find(s, id, "habitat"));
    }
    expect(s.phase).toBe("won");
  });
});
