import { describe, expect, it } from "vitest";
import {
  concentrationCardLabel, dealConcentration, flipConcentration, isConcentrationComplete, settleConcentration,
  type ConcentrationState,
} from "./concentration";

const pics = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Name${i}`, art: `/p${i}.png` }));
const deal = (n = 4, pairs = 3, rnd?: () => number): ConcentrationState => {
  const r = dealConcentration(pics(n), pairs, rnd);
  if (!r.ok) throw new Error("refused");
  return r.state;
};
const find = (s: ConcentrationState, id: string) => s.cards.map((c, i) => (c.picture.id === id ? i : -1)).filter((i) => i >= 0);
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe("concentration deck", () => {
  it("deals exactly two cards per picture with unique keys", () => {
    const s = deal(10, 5);
    expect(s.cards).toHaveLength(10);
    expect(new Set(s.cards.map((c) => c.key)).size).toBe(10);
    const counts = new Map<string, number>();
    s.cards.forEach((c) => counts.set(c.picture.id, (counts.get(c.picture.id) ?? 0) + 1));
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(counts.size).toBe(5);
    expect(s).toMatchObject({ faceUp: [], matched: [] });
  });
  it("collapses duplicates and does not mutate input", () => {
    const input = [...pics(3), ...pics(3)];
    const copy = JSON.stringify(input);
    const r = dealConcentration(input, 3);
    expect(r.ok && r.state.cards).toHaveLength(6);
    expect(JSON.stringify(input)).toBe(copy);
    expect(dealConcentration(input, 4)).toEqual({ ok: false, reason: "too-few-pictures", needed: 4, have: 3 });
  });
  it("refuses too few pictures without padding or capping", () => {
    expect(dealConcentration([], 2)).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
    expect(dealConcentration(pics(5), 6)).toMatchObject({ ok: false, needed: 6, have: 5 });
  });
  it("shuffles on replay", () => {
    const orders = new Set(Array.from({ length: 8 }, (_, i) => deal(6, 6, seeded(i + 1)).cards.map((c) => c.key).join()));
    expect(orders.size).toBeGreaterThan(1);
    expect(deal(6, 6, () => 0.999999).cards).toHaveLength(12);
  });
});

describe("concentration play", () => {
  it("ignores double taps, matched cards and out-of-range indices", () => {
    let s = flipConcentration(deal(), 0);
    expect(flipConcentration(s, 0)).toBe(s);
    expect(flipConcentration(s, 99)).toBe(s);
    const [a, b] = find(s, s.cards[0]!.picture.id);
    s = flipConcentration(s, b!);
    expect(s.matched).toEqual([s.cards[a!]!.picture.id]);
    expect(flipConcentration(s, a!)).toBe(s);
  });
  it("holds a mismatch for comparison, ignores extra flips, then recovers", () => {
    let s = deal();
    const id0 = s.cards[0]!.picture.id;
    const other = s.cards.findIndex((c) => c.picture.id !== id0);
    const third = s.cards.findIndex((c, i) => i !== 0 && i !== other);
    s = flipConcentration(flipConcentration(s, 0), other);
    expect(s.faceUp).toEqual([0, other]);
    expect(s.matched).toEqual([]);
    expect(flipConcentration(s, third)).toBe(s);
    s = settleConcentration(s);
    expect(s.faceUp).toEqual([]);
    expect(settleConcentration(s)).toBe(s);
    expect(flipConcentration(s, third).faceUp).toEqual([third]);
  });
  it("keeps matches visible and completes on the final pair; replay re-deals", () => {
    let s = deal(2, 2);
    for (const id of [...new Set(s.cards.map((c) => c.picture.id))]) {
      const [a, b] = find(s, id);
      s = flipConcentration(flipConcentration(s, a!), b!);
      expect(s.matched).toContain(id);
    }
    expect(isConcentrationComplete(s)).toBe(true);
    expect(s.faceUp).toEqual([]);
    const again = deal(2, 2);
    expect(again.matched).toEqual([]);
    expect(isConcentrationComplete(again)).toBe(false);
  });
  it("hides face-down names from assistive labels", () => {
    let s = deal();
    expect(s.cards.every((_, i) => !concentrationCardLabel(s, i).includes("Name"))).toBe(true);
    s = flipConcentration(s, 0);
    expect(concentrationCardLabel(s, 0)).toBe(s.cards[0]!.picture.name);
    expect(concentrationCardLabel(s, 1)).not.toContain("Name");
  });
});
