/** Creature Concentration's deck and turns (#812). */

import { describe, expect, it } from "vitest";
import {
  concentrationComplete,
  concentrationSizes,
  dealConcentration,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";

const picture = (id: string): ConcentrationPicture => ({ id, name: id.toUpperCase(), art: `/assets/${id}.webp` });
const pictures = ["a", "b", "c", "d", "e"].map(picture);

/** A repeatable stream in [0, 1). */
function seeded(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 48271) % 2147483647;
    return n / 2147483647;
  };
}

function deal(pairs: number, seed = 1, from: readonly ConcentrationPicture[] = pictures): ConcentrationState {
  const result = dealConcentration(from, pairs, seeded(seed));
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

/** The indices of each dealt picture's two cards. */
function pairsOf(state: ConcentrationState): [number, number][] {
  const byId = new Map<string, number[]>();
  state.cards.forEach((card, i) => byId.set(card.picture.id, [...(byId.get(card.picture.id) ?? []), i]));
  return [...byId.values()] as [number, number][];
}

describe("dealConcentration (#812)", () => {
  it("deals exactly two cards per distinct picture, with unique keys, all face down", () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const pairs of [2, 3, 5]) {
        const state = deal(pairs, seed);
        expect(state.cards).toHaveLength(pairs * 2);
        expect(new Set(state.cards.map((c) => c.key)).size).toBe(pairs * 2);
        expect(pairsOf(state)).toHaveLength(pairs);
        expect(pairsOf(state).every((cards) => cards.length === 2)).toBe(true);
        expect(state.faceUp).toEqual([]);
        expect(state.matched).toEqual([]);
      }
    }
  });

  it("collapses duplicate inputs, leaves the input alone and takes the default random", () => {
    const input = Object.freeze([picture("a"), picture("b"), picture("a"), picture("c")]);
    const before = JSON.stringify(input);
    const result = dealConcentration(input, 3);
    expect(result.ok && pairsOf(result.state).length).toBe(3);
    expect(result.ok && result.state.cards).toHaveLength(6);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("keeps an item's icon", () => {
    const state = deal(2, 1, [{ id: "rope", name: "Rope", art: null, icon: "rope" }, picture("a")]);
    expect(state.cards.filter((c) => c.picture.icon === "rope")).toHaveLength(2);
  });

  it("refuses too few distinct pictures rather than padding or dealing fewer", () => {
    expect(dealConcentration([picture("a"), picture("a"), picture("b")], 3)).toEqual({
      ok: false, reason: "too-few-pictures", needed: 3, have: 2,
    });
    expect(dealConcentration([], 2)).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
    expect(() => dealConcentration(pictures, 1)).toThrow(RangeError);
  });

  it("shuffles each deal", () => {
    const layouts = new Set(
      Array.from({ length: 20 }, (_, seed) => deal(5, seed + 1).cards.map((c) => c.key).join()),
    );
    expect(layouts.size).toBeGreaterThan(15);
  });

  it("offers larger boards only when there are pictures to fill them", () => {
    expect(concentrationSizes(2)).toEqual([]);
    expect(concentrationSizes(3)).toEqual([3]);
    expect(concentrationSizes(7)).toEqual([3, 6]);
    expect(concentrationSizes(20)).toEqual([3, 6, 8]);
  });
});

describe("turns (#812)", () => {
  it("ignores a double tap on one card and an index with no card", () => {
    const one = flipConcentration(deal(3), 0);
    expect(one.faceUp).toEqual([0]);
    expect(flipConcentration(one, 0)).toBe(one);
    expect(flipConcentration(one, -1)).toBe(one);
    expect(flipConcentration(one, 6)).toBe(one);
  });

  it("holds a mismatch for comparing, ignores extra flips, then turns it back", () => {
    const state = deal(3);
    const [first, second, third] = pairsOf(state) as [[number, number], [number, number], [number, number]];
    const compared = flipConcentration(flipConcentration(state, first[0]), second[0]);
    expect(compared.faceUp).toEqual([first[0], second[0]]);
    for (const index of [first[0], second[0], first[1], third[0]]) {
      expect(flipConcentration(compared, index)).toBe(compared);
    }
    const settled = settleConcentration(compared);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    expect(flipConcentration(settled, third[0]).faceUp).toEqual([third[0]]);
  });

  it("settling does nothing with fewer than two cards up", () => {
    const state = deal(3);
    expect(settleConcentration(state)).toBe(state);
    const one = flipConcentration(state, 0);
    expect(settleConcentration(one)).toBe(one);
  });

  it("keeps matches, ignores taps on them and completes on the final pair", () => {
    let state = deal(3);
    const all = pairsOf(state);
    for (const [n, [x, y]] of all.entries()) {
      expect(concentrationComplete(state)).toBe(false);
      state = flipConcentration(flipConcentration(state, x), y);
      expect(state.faceUp).toEqual([]);
      expect(state.matched).toHaveLength(n + 1);
      expect(flipConcentration(state, x)).toBe(state);
    }
    expect(concentrationComplete(state)).toBe(true);
  });

  it("re-dealing is a fresh game", () => {
    const [x, y] = pairsOf(deal(3))[0]!;
    expect(flipConcentration(flipConcentration(deal(3), x), y).matched).toHaveLength(1);
    expect(deal(3, 2)).toMatchObject({ faceUp: [], matched: [] });
  });
});
