/** Creature Concentration's deck and state (#812). */

import { describe, expect, it } from "vitest";
import {
  dealConcentration,
  flipConcentration,
  isConcentrationComplete,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";

const picture = (id: string): ConcentrationPicture => ({ id, name: id.toUpperCase(), art: `/assets/${id}.webp` });
const pool = ["a", "b", "c", "d", "e"].map(picture);

/** A repeatable [0,1) stream. */
function seeded(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

function deal(pictures: readonly ConcentrationPicture[] = pool, pairs = 3, random = seeded(1)): ConcentrationState {
  const result = dealConcentration(pictures, pairs, random);
  if (!result.ok) throw new Error("expected a deal");
  return result.state;
}

/** The two indices of each dealt picture. */
function pairsOf(state: ConcentrationState): [number, number][] {
  const byId = new Map<string, number[]>();
  state.cards.forEach((card, i) => byId.set(card.picture.id, [...(byId.get(card.picture.id) ?? []), i]));
  return [...byId.values()] as [number, number][];
}

describe("dealConcentration", () => {
  it("deals exactly two cards of each of `pairs` distinct pictures, face down", () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const pairs of [2, 3, 5]) {
        const state = deal(pool, pairs, seeded(seed));
        expect(state.cards).toHaveLength(pairs * 2);
        expect(pairsOf(state)).toHaveLength(pairs);
        expect(pairsOf(state).every((indices) => indices.length === 2)).toBe(true);
        expect(new Set(state.cards.map((c) => c.key)).size).toBe(pairs * 2);
        expect(state.faceUp).toEqual([]);
        expect(state.matched).toEqual([]);
      }
    }
  });

  it("collapses duplicate ids, keeps item icons and leaves the input alone", () => {
    const input = [picture("a"), picture("a"), { id: "rope", name: "Rope", art: null, icon: "rope" }];
    const before = structuredClone(input);
    const state = deal(input, 2);
    expect(state.cards.map((c) => c.picture.id).sort()).toEqual(["a", "a", "rope", "rope"]);
    expect(state.cards.find((c) => c.picture.id === "rope")?.picture).toEqual({ id: "rope", name: "Rope", art: null, icon: "rope" });
    expect(input).toEqual(before);
  });

  it("refuses too few distinct pictures rather than padding or shrinking", () => {
    expect(dealConcentration([picture("a"), picture("a"), picture("b")], 3)).toEqual({
      ok: false, reason: "too-few-pictures", needed: 3, have: 2,
    });
    expect(dealConcentration([], 2)).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
  });

  it("rejects a board of fewer than two pairs", () => {
    expect(() => dealConcentration(pool, 1)).toThrow(RangeError);
    expect(() => dealConcentration(pool, 2.5)).toThrow(RangeError);
  });

  it("shuffles each deal", () => {
    const orders = new Set(
      Array.from({ length: 20 }, (_, seed) => deal(pool, 5, seeded(seed + 1)).cards.map((c) => c.key).join()),
    );
    expect(orders.size).toBeGreaterThan(15);
  });
});

describe("playing a round", () => {
  it("ignores a repeat tap on one card and taps that are not cards", () => {
    const one = flipConcentration(deal(), 0);
    expect(one.faceUp).toEqual([0]);
    expect(flipConcentration(one, 0)).toBe(one);
    expect(flipConcentration(one, -1)).toBe(one);
    expect(flipConcentration(one, 99)).toBe(one);
  });

  it("holds a mismatch for comparing, ignores extra flips, then recovers", () => {
    const start = deal();
    const [[a, a2], [b], [c]] = pairsOf(start) as [[number, number], [number, number], [number, number]];
    const mismatch = flipConcentration(flipConcentration(start, a), b);
    expect(mismatch.faceUp).toEqual([a, b]);
    for (const index of [a, b, c, a2]) expect(flipConcentration(mismatch, index)).toBe(mismatch);

    const settled = settleConcentration(mismatch);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    expect(settleConcentration(settled)).toBe(settled);
    const one = flipConcentration(settled, a);
    expect(settleConcentration(one)).toBe(one); // one card up is not a mismatch
    expect(flipConcentration(one, a2).matched).toHaveLength(1);
  });

  it("keeps matches, and completes on the final pair", () => {
    let state = deal();
    const pairs = pairsOf(state);
    for (const [n, [first, second]] of pairs.entries()) {
      expect(isConcentrationComplete(state)).toBe(false);
      state = flipConcentration(flipConcentration(state, first), second);
      expect(state.faceUp).toEqual([]);
      expect(state.matched).toHaveLength(n + 1);
      expect(flipConcentration(state, first)).toBe(state);
      expect(settleConcentration(state)).toBe(state);
    }
    expect(isConcentrationComplete(state)).toBe(true);
  });
});
