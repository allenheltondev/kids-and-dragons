import { describe, expect, it } from "vitest";
import { awaitingSettle, concentrationComplete, dealConcentration, flipConcentration, settleConcentration } from "./concentration";

const pics = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase(), art: null }));
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const deal = (n = 3, r = seeded()) => { const d = dealConcentration(pics, n, r); if (!d.ok) throw new Error("deal"); return d.state; };
const pair = (s: ReturnType<typeof deal>, id: string) => s.cards.map((c, i) => (c.picture.id === id ? i : -1)).filter((i) => i >= 0);

describe("concentration (#812)", () => {
  it("deals exactly two cards per distinct picture with unique keys", () => {
    const s = deal(4);
    expect(s.cards).toHaveLength(8);
    expect(new Set(s.cards.map((c) => c.key)).size).toBe(8);
    const counts = new Map<string, number>();
    s.cards.forEach((c) => counts.set(c.picture.id, (counts.get(c.picture.id) ?? 0) + 1));
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(s.faceUp).toEqual([]); expect(s.matched).toEqual([]);
  });
  it("collapses duplicates and does not mutate input", () => {
    const input = [...pics, { ...pics[0]! }, { ...pics[1]! }];
    const copy = JSON.parse(JSON.stringify(input));
    const d = dealConcentration(input, 5, seeded(3));
    expect(d.ok && d.state.cards).toHaveLength(10);
    expect(input).toEqual(copy);
  });
  it("refuses too few pictures without padding or capping", () => {
    expect(dealConcentration(pics, 6)).toEqual({ ok: false, reason: "too-few-pictures", needed: 6, have: 5 });
    expect(dealConcentration([pics[0]!, pics[0]!, pics[1]!], 3)).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    expect(dealConcentration([], 2).ok).toBe(false);
  });
  it("shuffles on replay", () => {
    const orders = new Set([1, 2, 3, 4, 5, 6].map((n) => deal(5, seeded(n)).cards.map((c) => c.key).join()));
    expect(orders.size).toBeGreaterThan(1);
  });
  it("keeps a mismatch face up until settled, then turns it back", () => {
    const s = deal();
    const [a] = pair(s, s.cards[0]!.picture.id); const other = s.cards.findIndex((c) => c.picture.id !== s.cards[0]!.picture.id);
    const m = flipConcentration(flipConcentration(s, a!), other);
    expect(m.faceUp).toEqual([a, other]); expect(awaitingSettle(m)).toBe(true);
    const t = settleConcentration(m);
    expect(t.faceUp).toEqual([]); expect(t.matched).toEqual([]);
    expect(settleConcentration(t)).toBe(t);
  });
  it("ignores double taps, matched cards and extra flips during comparison", () => {
    const s = deal();
    const id = s.cards[0]!.picture.id; const [x, y] = pair(s, id) as [number, number];
    const one = flipConcentration(s, x);
    expect(flipConcentration(one, x)).toBe(one);
    expect(flipConcentration(one, -1)).toBe(one); expect(flipConcentration(one, 99)).toBe(one);
    const matched = flipConcentration(one, y);
    expect(matched.matched).toEqual([id]); expect(matched.faceUp).toEqual([]);
    expect(flipConcentration(matched, x)).toBe(matched);
    const o = s.cards.map((c, i) => (c.picture.id !== id ? i : -1)).filter((i) => i >= 0);
    const mm = flipConcentration(flipConcentration(matched, o[0]!), o.find((i) => s.cards[i]!.picture.id !== s.cards[o[0]!]!.picture.id)!);
    expect(awaitingSettle(mm)).toBe(true);
    for (let i = 0; i < s.cards.length; i++) expect(flipConcentration(mm, i)).toEqual(mm);
  });
  it("completes after the final pair and replays with a fresh deal", () => {
    let s = deal(2);
    const ids = [...new Set(s.cards.map((c) => c.picture.id))];
    for (const id of ids) { expect(concentrationComplete(s)).toBe(false); for (const i of pair(s, id)) s = flipConcentration(s, i); }
    expect(concentrationComplete(s)).toBe(true); expect(s.matched.sort()).toEqual(ids.sort());
    const again = deal(2, seeded(9));
    expect(again.matched).toEqual([]); expect(concentrationComplete(again)).toBe(false);
  });
});
