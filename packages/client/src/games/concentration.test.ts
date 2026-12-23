import { describe, expect, it } from "vitest";
import { boardColumns, cardLabel, dealConcentration, flipConcentration, isConcentrationComplete, settleConcentration, type ConcentrationState } from "./concentration";

const pics = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase(), art: null }));
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
function deal(pairs = 3, random = () => 0): ConcentrationState {
  const r = dealConcentration(pics, pairs, random);
  if (!r.ok) throw new Error("refused");
  return r.state;
}
const find = (s: ConcentrationState, id: string) => s.cards.map((c, i) => (c.picture.id === id ? i : -1)).filter((i) => i >= 0);
const pairOf = (s: ConcentrationState) => find(s, s.cards[0]!.picture.id);
const mismatch = (s: ConcentrationState) => [0, s.cards.findIndex((c) => c.picture.id !== s.cards[0]!.picture.id)] as const;

describe("concentration (#812)", () => {
  it("deck: exactly two cards per distinct picture, unique keys, fresh state", () => {
    const input = [...pics, pics[0]!, { ...pics[1]!, name: "dup" }];
    const copy = JSON.stringify(input);
    const r = dealConcentration(input, 4, Math.random);
    expect(JSON.stringify(input)).toBe(copy);
    if (!r.ok) throw new Error();
    const s = r.state;
    expect(s.cards).toHaveLength(8);
    expect(new Set(s.cards.map((c) => c.key)).size).toBe(8);
    for (const id of new Set(s.cards.map((c) => c.picture.id))) expect(find(s, id)).toHaveLength(2);
    expect(new Set(s.cards.map((c) => c.picture.id)).size).toBe(4);
    expect(s.faceUp).toEqual([]);
    expect(s.matched).toEqual([]);
  });
  it("duplicates collapse toward the distinct count", () => {
    const r = dealConcentration([pics[0]!, pics[0]!, pics[1]!], 3);
    expect(r).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
  });
  it("too few pictures: refuses, never pads or caps", () => {
    expect(dealConcentration(pics.slice(0, 2), 4)).toEqual({ ok: false, reason: "too-few-pictures", needed: 4, have: 2 });
    expect(dealConcentration([], 2)).toMatchObject({ ok: false, have: 0 });
    expect(dealConcentration(pics, 5).ok).toBe(true);
  });
  it("replay shuffles with the random source", () => {
    const keys = (s: ConcentrationState) => s.cards.map((c) => c.key).join();
    const seen = new Set([0, 0.99, 0.5, 0.3, 0.7].map((v) => keys(deal(5, seq(v, 0.1, v)))));
    expect(seen.size).toBeGreaterThan(1);
  });
  it("rapid taps: same card twice and out-of-range are ignored", () => {
    const s = deal();
    const one = flipConcentration(s, 2);
    expect(one.faceUp).toEqual([2]);
    expect(flipConcentration(one, 2)).toBe(one);
    expect(flipConcentration(one, 99)).toBe(one);
    expect(flipConcentration(one, -1)).toBe(one);
    expect(s.faceUp).toEqual([]);
  });
  it("mismatch stays visible until settled; extra flips ignored", () => {
    const s = deal();
    const [a, b] = mismatch(s);
    const cmp = flipConcentration(flipConcentration(s, a), b);
    expect(cmp.faceUp).toEqual([a, b]);
    expect(cmp.matched).toEqual([]);
    const third = s.cards.findIndex((_, i) => i !== a && i !== b);
    expect(flipConcentration(cmp, third)).toEqual(cmp);
    expect(flipConcentration(cmp, a)).toEqual(cmp);
    const back = settleConcentration(cmp);
    expect(back.faceUp).toEqual([]);
    expect(back.matched).toEqual([]);
    expect(settleConcentration(back)).toBe(back);
    expect(flipConcentration(back, third).faceUp).toEqual([third]);
  });
  it("settle is a no-op with one card up or none", () => {
    const s = deal();
    expect(settleConcentration(s)).toBe(s);
    const one = flipConcentration(s, 0);
    expect(settleConcentration(one)).toBe(one);
  });
  it("match stays visible and cannot be flipped again", () => {
    const s = deal();
    const [i, j] = pairOf(s);
    const m = flipConcentration(flipConcentration(s, i!), j!);
    expect(m.matched).toEqual([s.cards[i!]!.picture.id]);
    expect(m.faceUp).toEqual([]);
    expect(flipConcentration(m, i!)).toBe(m);
    expect(cardLabel(m, i!)).toContain("matched");
  });
  it("final pair completes the game; replay is a fresh deal", () => {
    let s = deal(2);
    for (const id of ["a", "b", "c", "d", "e"]) {
      const [i, j] = find(s, id);
      if (i === undefined) continue;
      s = flipConcentration(flipConcentration(s, i), j!);
      if (id !== [...new Set(s.cards.map((c) => c.picture.id))].pop() && isConcentrationComplete(s)) break;
    }
    expect(isConcentrationComplete(s)).toBe(true);
    expect(s.matched).toHaveLength(2);
    const again = deal(2);
    expect(again.matched).toEqual([]);
    expect(isConcentrationComplete(again)).toBe(false);
  });
  it("face-down cards hide their names from labels", () => {
    const s = deal();
    const name = s.cards[0]!.picture.name;
    expect(cardLabel(s, 0)).not.toContain(name);
    expect(cardLabel(flipConcentration(s, 0), 0)).toContain(name);
  });
  it("board fits a phone: at most 4 columns", () => {
    for (let pairs = 2; pairs <= 12; pairs++) expect(boardColumns(pairs * 2)).toBeLessThanOrEqual(4);
  });
});
