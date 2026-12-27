/** Creature Concentration's pure rules (#812). */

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

/** A repeatable random in [0,1). */
function seeded(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 48271) % 2147483647;
    return (n - 1) / 2147483646;
  };
}

function deal(pairs = 3, seed = 7, from: readonly ConcentrationPicture[] = pictures): ConcentrationState {
  const dealt = dealConcentration(from, pairs, seeded(seed));
  if (!dealt.ok) throw new Error(dealt.reason);
  return dealt.state;
}

const partner = (state: ConcentrationState, index: number): number =>
  state.cards.findIndex((c, i) => i !== index && c.picture.id === state.cards[index]!.picture.id);
const stranger = (state: ConcentrationState, index: number): number =>
  state.cards.findIndex((c) => c.picture.id !== state.cards[index]!.picture.id);
const flips = (state: ConcentrationState, ...indices: number[]): ConcentrationState =>
  indices.reduce(flipConcentration, state);

describe("dealConcentration", () => {
  it("deals exactly two cards of each of the asked-for pictures, with unique keys, face down", () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const state = deal(4, seed);
      expect(state.cards).toHaveLength(8);
      const counts = new Map<string, number>();
      for (const card of state.cards) counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
      expect([...counts.values()]).toEqual([2, 2, 2, 2]);
      expect(new Set(state.cards.map((c) => c.key)).size).toBe(8);
      expect(state.faceUp).toEqual([]);
      expect(state.matched).toEqual([]);
    }
  });

  it("collapses duplicate inputs by id and leaves the input alone", () => {
    const input = [picture("a"), picture("b"), { ...picture("a"), name: "Again" }];
    const before = JSON.stringify(input);
    const state = deal(2, 3, input);
    expect(state.cards.map((c) => c.picture.name).sort()).toEqual(["A", "A", "B", "B"]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("refuses too few distinct pictures rather than padding or shrinking the board", () => {
    expect(dealConcentration([picture("a"), picture("a"), picture("b")], 3)).toEqual({
      ok: false, reason: "too-few-pictures", needed: 3, have: 2,
    });
    expect(dealConcentration([], 2)).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
    expect(() => dealConcentration(pictures, 1)).toThrow(RangeError);
  });

  it("shuffles: a new deal lays the cards differently", () => {
    const layouts = new Set(
      Array.from({ length: 20 }, (_, i) => deal(5, i + 1).cards.map((c) => c.picture.id).join("")),
    );
    expect(layouts.size).toBeGreaterThan(10);
  });
});

describe("flipping and settling", () => {
  it("ignores a second tap on the face-up card, however fast it comes", () => {
    const one = flipConcentration(deal(), 0);
    expect(flips(one, 0, 0, 0)).toBe(one);
    expect(one.faceUp).toEqual([0]);
    expect(one.matched).toEqual([]);
  });

  it("keeps a mismatch up to compare, ignores extra flips, then turns it back", () => {
    const state = deal();
    const other = stranger(state, 0);
    const compared = flips(state, 0, other);
    expect(compared.faceUp).toEqual([0, other]);
    expect(compared.matched).toEqual([]);
    for (let i = 0; i < compared.cards.length; i += 1) expect(flipConcentration(compared, i)).toBe(compared);
    const settled = settleConcentration(compared);
    expect(settled.faceUp).toEqual([]);
    expect(settled.cards).toBe(state.cards);
    expect(flipConcentration(settled, 0).faceUp).toEqual([0]);
    expect(state.faceUp).toEqual([]); // never mutated
  });

  it("settling is nothing unless a mismatch is up", () => {
    const state = deal();
    expect(settleConcentration(state)).toBe(state);
    const one = flipConcentration(state, 0);
    expect(settleConcentration(one)).toBe(one);
  });

  it("keeps a match, and ignores taps on it and off the board", () => {
    const state = deal();
    const found = flips(state, 0, partner(state, 0));
    expect(found.matched).toEqual([state.cards[0]!.picture.id]);
    expect(found.faceUp).toEqual([]);
    for (const index of [0, partner(state, 0), -1, 99, 0.5]) expect(flipConcentration(found, index)).toBe(found);
  });

  it("completes on the final pair, and a new deal starts over", () => {
    let state = deal();
    const ids = [...new Set(state.cards.map((c) => c.picture.id))];
    for (const [n, id] of ids.entries()) {
      expect(concentrationComplete(state)).toBe(false);
      const first = state.cards.findIndex((c) => c.picture.id === id);
      state = flips(state, first, partner(state, first));
      expect(state.matched).toHaveLength(n + 1);
    }
    expect(concentrationComplete(state)).toBe(true);
    expect(flipConcentration(state, 0)).toBe(state);
    const again = deal(3, 11);
    expect(again.matched).toEqual([]);
    expect(again.faceUp).toEqual([]);
    expect(concentrationComplete(again)).toBe(false);
  });
});
