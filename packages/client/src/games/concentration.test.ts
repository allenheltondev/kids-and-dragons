import { describe, expect, it } from "vitest";
import { cardLabel, dealConcentration, flipConcentration, isComplete, settleConcentration, type ConcentrationState } from "./concentration";
const pics = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase(), art: null }));
const deal = (n = 3, r?: () => number): ConcentrationState => {
  const d = dealConcentration(pics, n, r); if (!d.ok) throw new Error("refused"); return d.state;
};
const idx = (s: ConcentrationState, id: string) => s.cards.flatMap((c, i) => (c.picture.id === id ? [i] : []));
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
describe("concentration (#812)", () => {
  it("deck invariants", () => {
    const input = [...pics, pics[0]!];
    const copy = JSON.stringify(input);
    const d = dealConcentration(input, 4); if (!d.ok) throw 0;
    expect(JSON.stringify(input)).toBe(copy);
    expect(d.state.cards).toHaveLength(8);
    expect(new Set(d.state.cards.map((c) => c.key)).size).toBe(8);
    const counts = new Map<string, number>();
    d.state.cards.forEach((c) => counts.set(c.picture.id, (counts.get(c.picture.id) ?? 0) + 1));
    expect(counts.size).toBe(4); expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(d.state).toMatchObject({ faceUp: [], matched: [] });
  });
  it("too few pictures, never padded or capped", () => {
    expect(dealConcentration([...pics.slice(0, 2), pics[0]!], 3)).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    expect(dealConcentration([], 2)).toMatchObject({ ok: false, have: 0 });
  });
  it("shuffles on replay", () => {
    const orders = new Set([1, 2, 3, 4, 5].map((s) => deal(5, lcg(s)).cards.map((c) => c.key).join()));
    expect(orders.size).toBeGreaterThan(1);
  });
  it("ignores double taps, repeated and invalid flips", () => {
    const s = deal(); const a = idx(s, "a")[0]!;
    const one = flipConcentration(s, a);
    expect(flipConcentration(one, a)).toBe(one);
    expect(flipConcentration(one, -1)).toBe(one);
    expect(flipConcentration(one, 99)).toBe(one);
  });
  it("mismatch stays up, blocks flips, then settles", () => {
    const s = deal(); const ids = [...new Set(s.cards.map((c) => c.picture.id))]; const [a] = idx(s, ids[0]!), [b] = idx(s, ids[1]!), [c] = idx(s, ids[2]!);
    const m = flipConcentration(flipConcentration(s, a!), b!);
    expect(m.faceUp).toEqual([a, b]); expect(m.matched).toEqual([]);
    expect(flipConcentration(m, c!)).toEqual(m);
    expect(settleConcentration(settleConcentration(m))).toMatchObject({ faceUp: [] });
    const [a2] = [idx(s, ids[0]!)[1]!];
    const again = flipConcentration(flipConcentration(settleConcentration(m), a!), a2);
    expect(again.matched).toEqual([ids[0]]); expect(again.faceUp).toEqual([]);
    expect(settleConcentration(s)).toBe(s);
  });
  it("match stays visible and cannot be reflipped; final pair completes", () => {
    let s = deal(2); const ids = [...new Set(s.cards.map((c) => c.picture.id))];
    for (const id of ids) { expect(isComplete(s)).toBe(false); const [x, y] = idx(s, id); s = flipConcentration(flipConcentration(s, x!), y!); }
    expect(s.matched).toEqual(ids); expect(s.faceUp).toEqual([]); expect(isComplete(s)).toBe(true);
    expect(flipConcentration(s, 0)).toBe(s);
  });
  it("tapping a matched card mid-game changes nothing", () => {
    let s = deal(3); const ids = [...new Set(s.cards.map((c) => c.picture.id))];
    const [x, y] = idx(s, ids[0]!); s = flipConcentration(flipConcentration(s, x!), y!);
    expect(flipConcentration(s, x!)).toBe(s);
    expect(flipConcentration(flipConcentration(s, x!), y!)).toBe(s);
  });
  it("face-down names are hidden from labels", () => {
    const s = deal(); const a = 0;
    expect(cardLabel(s, a)).toBe("Card 1, face down");
    expect(cardLabel(s, a)).toMatch(/^Card \d+, face down$/);
    expect(cardLabel(flipConcentration(s, a), a)).toBe(`Card 1, ${s.cards[a]!.picture.name}`);
  });
  it("replay re-deals fresh state", () => {
    let s = deal(2); const ids = [...new Set(s.cards.map((c) => c.picture.id))];
    for (const id of ids) { const [x, y] = idx(s, id); s = flipConcentration(flipConcentration(s, x!), y!); }
    expect(s.matched).toHaveLength(2);
    const fresh = deal(2);
    expect(fresh.matched).toEqual([]); expect(fresh.faceUp).toEqual([]);
    expect(isComplete(fresh)).toBe(false);
  });
});
