import { describe, expect, it } from "vitest";
import {
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";

const picture = (id: string): ConcentrationPicture => ({ id, name: id.toUpperCase(), art: `/assets/${id}.webp` });
const pictures = ["a", "b", "c", "d", "e"].map(picture);

/** A small seeded generator, so a failing deal can be dealt again. */
function seeded(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 48271) % 2147483647;
    return (n - 1) / 2147483646;
  };
}

function dealt(pairs = 3, seed = 7): ConcentrationState {
  const deal = dealConcentration(pictures, pairs, seeded(seed));
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const partner = (state: ConcentrationState, index: number): number =>
  state.cards.findIndex((c, i) => i !== index && c.picture.id === state.cards[index]!.picture.id);
const stranger = (state: ConcentrationState, index: number): number =>
  state.cards.findIndex((c) => c.picture.id !== state.cards[index]!.picture.id);

describe("Creature Concentration deck (#812)", () => {
  it("deals exactly two cards for each of the pairs asked for, with unique keys, all face down", () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      for (const pairs of [2, 3, 5]) {
        const state = dealt(pairs, seed);
        expect(state.cards).toHaveLength(pairs * 2);
        expect(new Set(state.cards.map((c) => c.key)).size).toBe(pairs * 2);
        const counts = new Map<string, number>();
        for (const card of state.cards) counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
        expect(counts.size).toBe(pairs);
        expect([...counts.values()].every((n) => n === 2)).toBe(true);
        expect(state.faceUp).toEqual([]);
        expect(state.matched).toEqual([]);
      }
    }
  });

  it("collapses duplicate ids and leaves the input alone", () => {
    const input = [picture("a"), picture("a"), picture("b"), picture("b")];
    const before = structuredClone(input);
    const deal = dealConcentration(input, 2, seeded(3));
    expect(deal.ok && deal.state.cards.map((c) => c.picture.id).sort()).toEqual(["a", "a", "b", "b"]);
    expect(input).toEqual(before);
  });

  it("keeps an item's icon", () => {
    const items = ["x", "y"].map((id) => ({ id, name: id, art: null, icon: "cake" }));
    const deal = dealConcentration(items, 2);
    expect(deal.ok && deal.state.cards.every((c) => c.picture.icon === "cake" && c.picture.art === null)).toBe(true);
  });

  it("refuses too few distinct pictures, never padding or dealing smaller", () => {
    expect(dealConcentration([picture("a"), picture("b"), picture("a")], 3)).toEqual({
      ok: false, reason: "too-few-pictures", needed: 3, have: 2,
    });
    expect(dealConcentration([], 2)).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
  });

  it("will not deal fewer than two pairs or part of a pair", () => {
    for (const pairs of [0, 1, 2.5, Number.NaN]) expect(() => dealConcentration(pictures, pairs)).toThrow(RangeError);
  });

  it("shuffles: a replay with other chances lays the cards out differently", () => {
    const layouts = new Set(
      Array.from({ length: 20 }, (_, i) => dealt(5, i * 101 + 1).cards.map((c) => c.key).join()),
    );
    expect(layouts.size).toBeGreaterThan(15);
  });
});

describe("Creature Concentration moves (#812)", () => {
  it("ignores a double tap on one card", () => {
    const once = flipConcentration(dealt(), 0);
    expect(once.faceUp).toEqual([0]);
    expect(flipConcentration(once, 0)).toBe(once);
  });

  it("holds a mismatch for comparison and ignores extra flips until it is settled", () => {
    const start = dealt();
    const other = stranger(start, 0);
    const mismatch = flipConcentration(flipConcentration(start, 0), other);
    expect(mismatch.faceUp).toEqual([0, other]);
    expect(mismatch.matched).toEqual([]);
    for (let i = 0; i < mismatch.cards.length; i += 1) expect(flipConcentration(mismatch, i)).toBe(mismatch);

    const settled = settleConcentration(mismatch);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    expect(flipConcentration(settled, 0).faceUp).toEqual([0]);
  });

  it("settling changes nothing without a mismatch", () => {
    const start = dealt();
    expect(settleConcentration(start)).toBe(start);
    const one = flipConcentration(start, 0);
    expect(settleConcentration(one)).toBe(one);
  });

  it("keeps a matched pair, which cannot be flipped again", () => {
    const start = dealt();
    const twin = partner(start, 0);
    const matched = flipConcentration(flipConcentration(start, 0), twin);
    expect(matched.matched).toEqual([start.cards[0]!.picture.id]);
    expect(matched.faceUp).toEqual([]);
    expect(flipConcentration(matched, 0)).toBe(matched);
    expect(flipConcentration(matched, twin)).toBe(matched);
  });

  it("ignores taps off the board", () => {
    const start = dealt();
    for (const index of [-1, 6, 1.5, Number.NaN]) expect(flipConcentration(start, index)).toBe(start);
  });

  it("is complete only once the final pair is matched", () => {
    let state = dealt();
    const ids = [...new Set(state.cards.map((c) => c.picture.id))];
    ids.forEach((id, n) => {
      expect(concentrationComplete(state)).toBe(false);
      const index = state.cards.findIndex((c) => c.picture.id === id);
      state = flipConcentration(flipConcentration(state, index), partner(state, index));
      expect(state.matched).toHaveLength(n + 1);
    });
    expect(concentrationComplete(state)).toBe(true);
    expect(state.faceUp).toEqual([]);
  });
});
