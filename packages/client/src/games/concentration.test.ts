/**
 * Creature Concentration (#812): the deck invariants, the tap rules and the
 * round's shape. Two cards per distinct picture, shuffled per deal; a double
 * tap, a matched card and any tap during a comparison change nothing; a
 * mismatch stays face-up until it is settled; matches stay visible; too few
 * pictures is a refusal that says how many more are needed.
 */

import { describe, expect, it } from "vitest";
import {
  concentrationComplete,
  dealConcentration,
  dealtPictureIds,
  flipConcentration,
  settleConcentration,
  type ConcentrationPicture,
  type ConcentrationState,
} from "./concentration";

const picture = (id: string, name = id): ConcentrationPicture => ({
  id,
  name,
  art: `/assets/${id}.webp`,
});

const pictures = (): ConcentrationPicture[] => [
  picture("a", "Alpha"),
  picture("b", "Beta"),
  picture("c", "Gamma"),
  picture("d", "Delta"),
];

/** A deterministic shuffle: always picks the last remaining item. */
const reverseRandom = (): (() => number) => {
  let call = 0;
  return () => {
    call += 1;
    return ((call * 7) % 10) / 10;
  };
};

/** Deal a 2-pair board and return the state, failing the test on a refusal. */
function deal2(pics: readonly ConcentrationPicture[] = pictures()): ConcentrationState {
  const result = dealConcentration(pics, 2, reverseRandom());
  if (!result.ok) throw new Error(`expected a deal, got ${result.reason}`);
  return result.state;
}

/** The indices of the two cards of one picture id. */
function indicesOf(state: ConcentrationState, id: string): number[] {
  return state.cards.map((card, index) => (card.picture.id === id ? index : -1)).filter((i) => i >= 0);
}

describe("dealConcentration (#812)", () => {
  it("deals exactly two cards per distinct picture, with unique stable keys", () => {
    const state = deal2();
    expect(state.cards).toHaveLength(4); // 2 pairs x 2 cards
    const ids = state.cards.map((card) => card.picture.id).sort();
    expect(ids).toEqual(["a", "a", "b", "b"].sort()); // exactly two of each dealt picture
    const keys = state.cards.map((card) => card.key);
    expect(new Set(keys).size).toBe(keys.length); // unique
    expect(state.faceUp).toEqual([]);
    expect(state.matched).toEqual([]);
  });

  it("collapses duplicate input ids and never mutates the input", () => {
    const input = [picture("a"), picture("a"), picture("b"), picture("b"), picture("c")];
    const before = JSON.stringify(input);
    const result = dealConcentration(input, 2, reverseRandom());
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Three distinct pictures, two pairs dealt: two cards per dealt picture.
      expect(result.state.cards).toHaveLength(4);
      const counts = new Map<string, number>();
      for (const card of result.state.cards) {
        counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
      }
      for (const count of counts.values()) expect(count).toBe(2);
    }
    expect(JSON.stringify(input)).toBe(before);
  });

  it("refuses when distinct pictures are fewer than the pairs asked, naming needed and have", () => {
    const few = [picture("a"), picture("b")];
    const result = dealConcentration(few, 3);
    expect(result).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    // Duplicates do not count toward the distinct total.
    const dupes = [picture("a"), picture("a"), picture("b")];
    expect(dealConcentration(dupes, 3)).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    // Never pads with invented pictures and never silently caps: 1 pair is refused too.
    expect(dealConcentration([picture("a")], 2)).toEqual({
      ok: false,
      reason: "too-few-pictures",
      needed: 2,
      have: 1,
    });
  });

  it("shuffles: two deals with different random sources land in different orders", () => {
    const first = dealConcentration(pictures(), 4, () => 0); // always picks index 0
    const second = dealConcentration(pictures(), 4, () => 0.999999); // always picks the last
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      const orderA = first.state.cards.map((card) => card.key).join(",");
      const orderB = second.state.cards.map((card) => card.key).join(",");
      expect(orderA).not.toBe(orderB);
      // Same pictures either way, just a different order.
      expect([...first.state.cards.map((c) => c.key)].sort()).toEqual(
        [...second.state.cards.map((c) => c.key)].sort(),
      );
    }
  });
});

describe("flipConcentration (#812)", () => {
  it("turns one card face-up, then ignores a double tap on it", () => {
    let state = deal2();
    state = flipConcentration(state, 0);
    expect(state.faceUp).toEqual([0]);
    const afterDoubleTap = flipConcentration(state, 0);
    expect(afterDoubleTap).toBe(state); // unchanged, same reference
    expect(afterDoubleTap.faceUp).toEqual([0]);
  });

  it("a matching second flip records the picture id and keeps both cards visible", () => {
    let state = deal2();
    const [i, j] = indicesOf(state, state.cards[0]!.picture.id);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!);
    expect(state.matched).toEqual([state.cards[0]!.picture.id]);
    expect(state.faceUp).toEqual([]); // matched cards leave the comparison
    // Matched cards stay visible: tapping them again changes nothing.
    const after = flipConcentration(state, i!);
    expect(after).toBe(state);
  });

  it("a mismatching second flip leaves both face-up for the child to compare", () => {
    let state = deal2();
    // Find two cards of different pictures.
    const aIndex = 0;
    const bIndex = state.cards.findIndex((card, index) => index !== 0 && card.picture.id !== state.cards[0]!.picture.id);
    state = flipConcentration(state, aIndex);
    state = flipConcentration(state, bIndex);
    expect(state.faceUp).toEqual([aIndex, bIndex]); // both still up, no instant flip-back
    expect(state.matched).toEqual([]);
  });

  it("ignores extra flips while a mismatch awaits settlement", () => {
    let state = deal2();
    const bIndex = state.cards.findIndex((card, index) => index !== 0 && card.picture.id !== state.cards[0]!.picture.id);
    state = flipConcentration(state, 0);
    state = flipConcentration(state, bIndex); // mismatch: both up
    expect(state.faceUp).toHaveLength(2);
    // Rapid taps on any other card during the comparison change nothing.
    for (const index of state.cards.map((_, i) => i)) {
      const next = flipConcentration(state, index);
      expect(next).toBe(state);
    }
  });

  it("ignores taps on matched cards and on indices outside the board", () => {
    let state = deal2();
    const [i, j] = indicesOf(state, state.cards[0]!.picture.id);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!); // matched
    expect(flipConcentration(state, i!)).toBe(state);
    expect(flipConcentration(state, j!)).toBe(state);
    expect(flipConcentration(state, -1)).toBe(state);
    expect(flipConcentration(state, 999)).toBe(state);
  });
});

describe("settleConcentration (#812)", () => {
  it("turns a compared mismatch face-down; no-op otherwise", () => {
    let state = deal2();
    // No comparison in progress: no-op.
    expect(settleConcentration(state)).toBe(state);
    state = flipConcentration(state, 0);
    expect(settleConcentration(state)).toBe(state); // one card up is not a comparison

    const bIndex = state.cards.findIndex((card, index) => index !== 0 && card.picture.id !== state.cards[0]!.picture.id);
    state = flipConcentration(state, bIndex); // mismatch
    expect(state.faceUp).toHaveLength(2);
    const settled = settleConcentration(state);
    expect(settled.faceUp).toEqual([]); // turned back over
    expect(settled.matched).toEqual([]);
    // And settling again is a no-op.
    expect(settleConcentration(settled)).toBe(settled);
  });

  it("does not turn a matched pair back over", () => {
    let state = deal2();
    const [i, j] = indicesOf(state, state.cards[0]!.picture.id);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!); // match
    expect(settleConcentration(state)).toBe(state); // nothing to settle
    expect(state.matched).toHaveLength(1);
  });
});

describe("the round (#812)", () => {
  it("recovers from a mismatch: settle, then flip the same cards again", () => {
    let state = deal2();
    const bIndex = state.cards.findIndex((card, index) => index !== 0 && card.picture.id !== state.cards[0]!.picture.id);
    state = flipConcentration(state, 0);
    state = flipConcentration(state, bIndex); // mismatch
    state = settleConcentration(state); // turn back over
    expect(state.faceUp).toEqual([]);
    // The same cards can be flipped again now.
    state = flipConcentration(state, 0);
    expect(state.faceUp).toEqual([0]);
  });

  it("completes when the final pair is matched, and replay re-deals", () => {
    let state = deal2();
    expect(concentrationComplete(state)).toBe(false);
    const dealt = dealtPictureIds(state);
    expect(dealt).toHaveLength(2);

    // Match the first pair.
    const [i, j] = indicesOf(state, dealt[0]!);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!);
    expect(concentrationComplete(state)).toBe(false);

    // Match the final pair.
    const [k, l] = indicesOf(state, dealt[1]!);
    state = flipConcentration(state, k!);
    state = flipConcentration(state, l!);
    expect(state.matched.sort()).toEqual([...dealt].sort());
    expect(concentrationComplete(state)).toBe(true);

    // Replay is a fresh deal: same pictures available, new shuffle, nothing carried over.
    const replay = dealConcentration(pictures(), 2, () => 0.5);
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.state.faceUp).toEqual([]);
      expect(replay.state.matched).toEqual([]);
      expect(concentrationComplete(replay.state)).toBe(false);
    }
  });

  it("a full round played through rapid taps ends complete", () => {
    let state = deal2();
    const dealt = dealtPictureIds(state);
    // Play perfectly but with double taps and out-of-range taps mixed in.
    for (const id of dealt) {
      const [i, j] = indicesOf(state, id);
      state = flipConcentration(state, i!);
      state = flipConcentration(state, i!); // double tap: ignored
      state = flipConcentration(state, 999); // out of range: ignored
      state = flipConcentration(state, j!);
    }
    expect(concentrationComplete(state)).toBe(true);
    expect(state.matched).toHaveLength(2);
  });
});
