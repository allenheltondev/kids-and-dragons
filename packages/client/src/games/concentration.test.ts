/**
 * Creature Concentration (#812): the pure deck and state core.
 *
 * Deck invariants, rapid taps, mismatch recovery, the final pair, replay
 * and the too-few-pictures refusal, each against the exported functions.
 */

import { describe, expect, it } from "vitest";
import {
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
} from "./concentration";
import type { ConcentrationPicture, ConcentrationState } from "./concentration";

const pic = (id: string, name?: string): ConcentrationPicture => ({
  id,
  name: name ?? id,
  art: `/assets/${id}.webp`,
});

/** A deterministic shuffle: reverse the deck. */
const reverse = (): (() => number) => {
  let calls = 0;
  return () => {
    // Always pick j = 0 so Fisher-Yates walks the array into reverse.
    calls++;
    return 0;
  };
};

/** A random source that cycles, so two deals differ. */
function cycling(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
}

function dealOrThrow(pictures: readonly ConcentrationPicture[], pairs: number, random?: () => number): ConcentrationState {
  const result = dealConcentration(pictures, pairs, random);
  if (!result.ok) throw new Error(`deal refused: ${result.reason}`);
  return result.state;
}

/** Find the indices of the two cards of one picture id. */
function indicesOf(state: ConcentrationState, pictureId: string): number[] {
  return state.cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.picture.id === pictureId)
    .map(({ index }) => index);
}

describe("dealConcentration (#812)", () => {
  it("deals exactly two cards per distinct picture with unique stable keys", () => {
    const state = dealOrThrow([pic("a"), pic("b"), pic("c")], 3, reverse());
    expect(state.cards).toHaveLength(6);
    const keys = state.cards.map((card) => card.key);
    expect(new Set(keys).size).toBe(6);
    for (const id of ["a", "b", "c"]) {
      expect(indicesOf(state, id)).toHaveLength(2);
    }
    expect(state.faceUp).toEqual([]);
    expect(state.matched).toEqual([]);
  });

  it("collapses duplicate picture ids and never mutates the input", () => {
    const input = [pic("a"), pic("b"), pic("a"), pic("c"), pic("b")];
    const before = JSON.stringify(input);
    const state = dealOrThrow(input, 3, reverse());
    expect(JSON.stringify(input)).toBe(before);
    expect(state.cards).toHaveLength(6);
    expect(new Set(state.cards.map((card) => card.picture.id)).size).toBe(3);
  });

  it("deals only the asked-for number of pairs from a larger pool", () => {
    const state = dealOrThrow([pic("a"), pic("b"), pic("c"), pic("d"), pic("e")], 2, reverse());
    expect(state.cards).toHaveLength(4);
    expect(new Set(state.cards.map((card) => card.picture.id)).size).toBe(2);
  });

  it("refuses when distinct pictures are fewer than the pairs asked, with needed and have", () => {
    const result = dealConcentration([pic("a"), pic("b"), pic("a")], 3, reverse());
    expect(result).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    // Never pads with invented pictures and never silently caps.
    const fewer = dealConcentration([pic("a")], 2, reverse());
    expect(fewer).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 1 });
    const none = dealConcentration([], 2, reverse());
    expect(none).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 0 });
  });

  it("shuffles the deal and deals a different order on replay", () => {
    const pictures = [pic("a"), pic("b"), pic("c"), pic("d")];
    const first = dealOrThrow(pictures, 4, cycling(1));
    const second = dealOrThrow(pictures, 4, cycling(2));
    const order = (s: ConcentrationState) => s.cards.map((card) => card.key).join(",");
    // Same cards, different order: replay shuffles.
    expect([...first.cards.map((c) => c.key)].sort()).toEqual([...second.cards.map((c) => c.key)].sort());
    expect(order(first)).not.toBe(order(second));
    // A random source that always picks the last position (j = i, no swap)
    // leaves the deal in input order: the shuffle is driven by `random`.
    const identity = dealOrThrow(pictures, 4, () => 0.999999);
    expect(order(identity)).toBe(pictures.flatMap((p) => [`${p.id}#0`, `${p.id}#1`]).join(","));
    // A different constant source produces a different, still-deterministic order.
    const moved = dealOrThrow(pictures, 4, () => 0);
    expect(order(moved)).not.toBe(order(identity));
    expect([...moved.cards.map((c) => c.key)].sort()).toEqual([...identity.cards.map((c) => c.key)].sort());
  });
});

describe("flipConcentration (#812)", () => {
  it("turns one card face up, then ignores a double tap on it", () => {
    let state = dealOrThrow([pic("a"), pic("b"), pic("c")], 3, reverse());
    state = flipConcentration(state, 0);
    expect(state.faceUp).toEqual([0]);
    const afterDoubleTap = flipConcentration(state, 0);
    expect(afterDoubleTap).toBe(state); // unchanged, same object
    expect(afterDoubleTap.faceUp).toEqual([0]);
  });

  it("ignores flips out of range", () => {
    const state = dealOrThrow([pic("a"), pic("b")], 2, reverse());
    expect(flipConcentration(state, -1)).toBe(state);
    expect(flipConcentration(state, 99)).toBe(state);
  });

  it("adds a matching second flip to matched and keeps the pair visible", () => {
    let state = dealOrThrow([pic("a"), pic("b"), pic("c")], 3, reverse());
    const [i, j] = indicesOf(state, "a") as [number, number];
    state = flipConcentration(state, i);
    state = flipConcentration(state, j);
    expect(state.matched).toEqual(["a"]);
    expect(state.faceUp).toEqual([]);
    // The matched cards stay visible: flipping them again changes nothing.
    expect(flipConcentration(state, i)).toBe(state);
    expect(flipConcentration(state, j)).toBe(state);
  });

  it("leaves a mismatching second flip face up for comparison, and ignores extra flips until settled", () => {
    let state = dealOrThrow([pic("a"), pic("b"), pic("c")], 3, reverse());
    const a = indicesOf(state, "a")[0]!;
    const b = indicesOf(state, "b")[0]!;
    const c = indicesOf(state, "c")[0]!;
    state = flipConcentration(state, a);
    state = flipConcentration(state, b);
    // Both stay face up: no instant flip-back.
    expect(state.faceUp).toEqual([a, b]);
    expect(state.matched).toEqual([]);
    // Extra flips during the comparison change nothing.
    expect(flipConcentration(state, c)).toBe(state);
    expect(flipConcentration(state, a)).toBe(state);
    expect(flipConcentration(state, b)).toBe(state);
  });
});

describe("settleConcentration (#812)", () => {
  it("turns a compared mismatch back face down", () => {
    let state = dealOrThrow([pic("a"), pic("b"), pic("c")], 3, reverse());
    const a = indicesOf(state, "a")[0]!;
    const b = indicesOf(state, "b")[0]!;
    state = flipConcentration(state, a);
    state = flipConcentration(state, b);
    expect(state.faceUp).toHaveLength(2);
    const settled = settleConcentration(state);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    // After settling, cards can be flipped again (mismatch recovery).
    const reflip = flipConcentration(settled, a);
    expect(reflip.faceUp).toEqual([a]);
  });

  it("is a no-op with nothing compared or one card up", () => {
    let state = dealOrThrow([pic("a"), pic("b")], 2, reverse());
    expect(settleConcentration(state)).toBe(state);
    state = flipConcentration(state, 0);
    expect(settleConcentration(state)).toBe(state);
  });
});

describe("completion and replay (#812)", () => {
  it("is complete when matched covers every dealt picture, including the final pair", () => {
    let state = dealOrThrow([pic("a"), pic("b")], 2, reverse());
    expect(concentrationComplete(state)).toBe(false);
    for (const id of ["a", "b"]) {
      const [i, j] = indicesOf(state, id) as [number, number];
      state = flipConcentration(state, i);
      state = flipConcentration(state, j);
    }
    expect(state.matched.sort()).toEqual(["a", "b"]);
    expect(concentrationComplete(state)).toBe(true);
    // No cards left face up, everything matched.
    expect(state.faceUp).toEqual([]);
  });

  it("re-deals a fresh shuffled board on replay", () => {
    const pictures = [pic("a"), pic("b"), pic("c"), pic("d")];
    const first = dealOrThrow(pictures, 4, cycling(7));
    // Play the first board to completion.
    let played = first;
    for (const id of ["a", "b", "c", "d"]) {
      const [i, j] = indicesOf(played, id) as [number, number];
      played = flipConcentration(played, i);
      played = flipConcentration(played, j);
    }
    expect(concentrationComplete(played)).toBe(true);
    // Replay: a fresh deal, nothing carried over.
    const replayed = dealOrThrow(pictures, 4, cycling(8));
    expect(replayed.faceUp).toEqual([]);
    expect(replayed.matched).toEqual([]);
    expect(concentrationComplete(replayed)).toBe(false);
    expect(replayed.cards.map((c) => c.key).sort()).toEqual(first.cards.map((c) => c.key).sort());
  });
});
