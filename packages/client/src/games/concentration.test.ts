import { describe, expect, it } from "vitest";
import {
  concentrationCardLabel, concentrationComplete, dealConcentration, flipConcentration, settleConcentration,
  type ConcentrationState,
} from "./concentration";

const pics = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase(), art: null }));
const deal = (pairs = 3, rnd?: () => number): ConcentrationState => {
  const r = dealConcentration(pics, pairs, rnd);
  if (!r.ok) throw new Error("deal");
  return r.state;
};
const idx = (s: ConcentrationState, id: string) => s.cards.flatMap((c, i) => (c.picture.id === id ? [i] : []));
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe("concentration deck", () => {
  it("deals exactly two cards per distinct picture with unique keys", () => {
    const input = [...pics, pics[0]!, pics[1]!];
    const copy = JSON.stringify(input);
    const r = dealConcentration(input, 4);
    expect(JSON.stringify(input)).toBe(copy);
    if (!r.ok) throw new Error();
    const s = r.state;
    expect(s.cards).toHaveLength(8);
    expect(new Set(s.cards.map((c) => c.key)).size).toBe(8);
    const counts = new Map<string, number>();
    for (const c of s.cards) counts.set(c.picture.id, (counts.get(c.picture.id) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(s.faceUp).toEqual([]);
    expect(s.matched).toEqual([]);
  });
  it("refuses too few pictures without padding or capping", () => {
    expect(dealConcentration(pics, 6)).toEqual({ ok: false, reason: "too-few-pictures", needed: 6, have: 5 });
    expect(dealConcentration([pics[0]!, pics[0]!, pics[1]!], 3)).toMatchObject({ ok: false, needed: 3, have: 2 });
    expect(dealConcentration([], 2)).toMatchObject({ ok: false, have: 0 });
  });
  it("shuffles on replay", () => {
    const orders = new Set<string>();
    for (let seed = 1; seed < 8; seed++) orders.add(deal(5, lcg(seed)).cards.map((c) => c.key).join());
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe("concentration play", () => {
  it("ignores a double tap on one card", () => {
    const s = flipConcentration(deal(), 0);
    expect(flipConcentration(s, 0)).toBe(s);
    expect(s.faceUp).toEqual([0]);
  });
  it("lets a mismatch stay up, ignores flips until settled, then recovers", () => {
    const s0 = deal();
    const a = idx(s0, s0.cards[0]!.picture.id)[0]!;
    const other = s0.cards.findIndex((c) => c.picture.id !== s0.cards[a]!.picture.id);
    const s1 = flipConcentration(flipConcentration(s0, a), other);
    expect(s1.faceUp).toEqual([a, other]);
    expect(s1.matched).toEqual([]);
    const third = s0.cards.findIndex((_, i) => i !== a && i !== other);
    expect(flipConcentration(s1, third)).toBe(s1);
    const s2 = settleConcentration(s1);
    expect(s2.faceUp).toEqual([]);
    expect(settleConcentration(s2)).toBe(s2);
    expect(flipConcentration(s2, third).faceUp).toEqual([third]);
  });
  it("keeps matches visible and ignores flipping them", () => {
    const s0 = deal();
    const [x, y] = idx(s0, s0.cards[0]!.picture.id) as [number, number];
    const s = flipConcentration(flipConcentration(s0, x), y);
    expect(s.matched).toEqual([s0.cards[0]!.picture.id]);
    expect(s.faceUp).toEqual([]);
    expect(flipConcentration(s, x)).toBe(s);
    expect(settleConcentration(s)).toBe(s);
  });
  it("ignores out-of-range indices", () => {
    const s = deal();
    expect(flipConcentration(s, -1)).toBe(s);
    expect(flipConcentration(s, 99)).toBe(s);
  });
  it("completes on the final pair, and a re-deal replays", () => {
    let s = deal(2);
    for (const id of s.cards.map((c) => c.picture.id).filter((v, i, a) => a.indexOf(v) === i)) {
      expect(concentrationComplete(s)).toBe(false);
      const [x, y] = idx(s, id) as [number, number];
      s = flipConcentration(flipConcentration(s, x), y);
    }
    expect(concentrationComplete(s)).toBe(true);
    const again = deal(2);
    expect(again.matched).toEqual([]);
    expect(concentrationComplete(again)).toBe(false);
  });
  it("hides face-down names from labels", () => {
    const s0 = deal();
    const name = s0.cards[0]!.picture.name;
    expect(concentrationCardLabel(s0, 0)).not.toContain(name);
    expect(concentrationCardLabel(flipConcentration(s0, 0), 0)).toContain(name);
  });
});
