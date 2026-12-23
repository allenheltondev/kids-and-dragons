/**
 * The Creature Concentration core (#812): deck invariants, rapid taps,
 * mismatch recovery, the final pair, replay and too few pictures.
 */

import { describe, expect, it } from "vitest";
import {
  concentrationAwaitingSettlement,
  concentrationCardFaceUp,
  concentrationCardLabel,
  concentrationComplete,
  dealConcentration,
  flipConcentration,
  settleConcentration,
} from "./concentration";
import type { ConcentrationPicture, ConcentrationState } from "./concentration";

const picture = (id: string, name = id): ConcentrationPicture => ({
  id,
  name,
  art: `/assets/${id}.webp`,
});

const pictures = (ids: string[]): ConcentrationPicture[] => ids.map((id) => picture(id));

/** A deterministic random source: same seed, same sequence, in [0,1). */
function makeRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** Deal or fail the test: every deal here is expected to succeed. */
function deal(ids: string[], pairs: number, seed = 1): ConcentrationState {
  const result = dealConcentration(pictures(ids), pairs, makeRandom(seed));
  if (!result.ok) throw new Error(`deal refused: ${result.reason}`);
  return result.state;
}

/** Indices of the two cards of one picture id in a dealt state. */
function pairIndices(state: ConcentrationState, id: string): [number, number] {
  const indices = state.cards
    .map((card, index) => (card.picture.id === id ? index : -1))
    .filter((index) => index >= 0);
  if (indices.length !== 2) throw new Error(`picture ${id} does not have exactly two cards`);
  return [indices[0] as number, indices[1] as number];
}

describe("dealConcentration: deck invariants", () => {
  it("deals exactly two cards per distinct picture, with unique stable keys", () => {
    const state = deal(["a", "b", "c"], 3);
    expect(state.cards).toHaveLength(6);
    const counts = new Map<string, number>();
    for (const card of state.cards) {
      counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual(["a", "b", "c"]);
    expect([...counts.values()]).toEqual([2, 2, 2]);
    const keys = state.cards.map((card) => card.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(state.faceUp).toEqual([]);
    expect(state.matched).toEqual([]);
  });

  it("deals exactly `pairs` pictures when more are available, never more", () => {
    const state = deal(["a", "b", "c", "d", "e", "f"], 3);
    expect(state.cards).toHaveLength(6);
    const ids = new Set(state.cards.map((card) => card.picture.id));
    expect(ids.size).toBe(3);
    for (const id of ids) {
      expect(["a", "b", "c", "d", "e", "f"]).toContain(id);
      expect(state.cards.filter((card) => card.picture.id === id)).toHaveLength(2);
    }
  });

  it("collapses duplicate inputs by id and never mutates the input", () => {
    const input = [picture("a", "Alpha"), picture("a", "Alpha again"), picture("b", "Beta")];
    const frozen = Object.freeze(input.map((p) => Object.freeze({ ...p })));
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown;
    const result = dealConcentration(frozen, 2, makeRandom(1));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cards).toHaveLength(4);
      expect(new Set(result.state.cards.map((card) => card.picture.id))).toEqual(new Set(["a", "b"]));
      // The first occurrence wins.
      expect(result.state.cards.find((card) => card.picture.id === "a")?.picture.name).toBe("Alpha");
    }
    expect(input).toEqual(snapshot);
    // Duplicates count once towards "too few": two entries, one distinct id.
    const refused = dealConcentration([picture("a"), picture("a")], 2, makeRandom(1));
    expect(refused).toEqual({ ok: false, reason: "too-few-pictures", needed: 2, have: 1 });
  });

  it("shuffles with the given random source: same seed deals the same board, different seeds differ", () => {
    const ids = ["a", "b", "c", "d"];
    const first = deal(ids, 4, 7);
    const again = deal(ids, 4, 7);
    expect(again.cards.map((card) => card.key)).toEqual(first.cards.map((card) => card.key));
    const other = deal(ids, 4, 99);
    expect(other.cards.map((card) => card.key)).not.toEqual(first.cards.map((card) => card.key));
    // Both are still valid decks of the same pictures.
    expect([...other.cards.map((card) => card.picture.id)].sort()).toEqual(
      [...first.cards.map((card) => card.picture.id)].sort(),
    );
  });

  it("deals without a random source (Math.random default)", () => {
    const result = dealConcentration(pictures(["a", "b"]), 2);
    expect(result.ok).toBe(true);
  });
});

describe("dealConcentration: too few pictures", () => {
  it("refuses with needed and have, never padding or capping", () => {
    expect(dealConcentration(pictures(["a", "b"]), 3, makeRandom(1))).toEqual({
      ok: false,
      reason: "too-few-pictures",
      needed: 3,
      have: 2,
    });
    expect(dealConcentration([], 2, makeRandom(1))).toEqual({
      ok: false,
      reason: "too-few-pictures",
      needed: 2,
      have: 0,
    });
  });

  it("refuses a board smaller than two pairs", () => {
    const result = dealConcentration(pictures(["a", "b", "c"]), 1, makeRandom(1));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("too-few-pictures");
      expect(result.needed).toBe(2);
      expect(result.have).toBe(3);
    }
  });

  it("deals when distinct pictures exactly equal pairs", () => {
    const result = dealConcentration(pictures(["a", "b"]), 2, makeRandom(1));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.cards).toHaveLength(4);
  });
});

describe("flipConcentration: rapid taps and comparison", () => {
  it("flips a face-down card face up", () => {
    const state = deal(["a", "b"], 2);
    const next = flipConcentration(state, 0);
    expect(next.faceUp).toEqual([0]);
    expect(next.matched).toEqual([]);
    // The previous state is untouched.
    expect(state.faceUp).toEqual([]);
  });

  it("ignores a double tap on one card", () => {
    const state = deal(["a", "b"], 2);
    const up = flipConcentration(state, 0);
    expect(flipConcentration(up, 0)).toBe(up);
  });

  it("ignores flips of a matched card", () => {
    let state = deal(["a", "b"], 2);
    const [i, j] = pairIndices(state, "a");
    state = flipConcentration(state, i);
    state = flipConcentration(state, j);
    expect(state.matched).toEqual(["a"]);
    expect(flipConcentration(state, i)).toBe(state);
    expect(flipConcentration(state, j)).toBe(state);
  });

  it("leaves a mismatching second flip face up: no instant flip-back", () => {
    let state = deal(["a", "b"], 2);
    const [i] = pairIndices(state, "a");
    const [k] = pairIndices(state, "b");
    state = flipConcentration(state, i);
    state = flipConcentration(state, k);
    expect(state.faceUp).toEqual([i, k]);
    expect(state.matched).toEqual([]);
    expect(concentrationAwaitingSettlement(state)).toBe(true);
    expect(concentrationCardFaceUp(state, i)).toBe(true);
    expect(concentrationCardFaceUp(state, k)).toBe(true);
  });

  it("ignores extra flips during a comparison, including on the compared cards", () => {
    let state = deal(["a", "b", "c"], 3);
    const [i] = pairIndices(state, "a");
    const [k] = pairIndices(state, "b");
    const [m] = pairIndices(state, "c");
    state = flipConcentration(state, i);
    state = flipConcentration(state, k);
    const comparing = state;
    expect(flipConcentration(comparing, m)).toBe(comparing);
    expect(flipConcentration(comparing, i)).toBe(comparing);
    expect(flipConcentration(comparing, k)).toBe(comparing);
  });

  it("ignores out-of-range and non-integer indices", () => {
    const state = deal(["a", "b"], 2);
    expect(flipConcentration(state, -1)).toBe(state);
    expect(flipConcentration(state, state.cards.length)).toBe(state);
    expect(flipConcentration(state, 0.5)).toBe(state);
    expect(flipConcentration(state, Number.NaN)).toBe(state);
  });

  it("adds a matching second flip to matched and keeps the pair visible", () => {
    let state = deal(["a", "b"], 2);
    const [i, j] = pairIndices(state, "a");
    state = flipConcentration(state, i);
    state = flipConcentration(state, j);
    expect(state.matched).toEqual(["a"]);
    expect(state.faceUp).toEqual([]);
    expect(concentrationAwaitingSettlement(state)).toBe(false);
    expect(concentrationCardFaceUp(state, i)).toBe(true);
    expect(concentrationCardFaceUp(state, j)).toBe(true);
  });
});

describe("settleConcentration: mismatch recovery", () => {
  it("turns a compared mismatch face down, then play continues", () => {
    let state = deal(["a", "b", "c"], 3);
    const [i] = pairIndices(state, "a");
    const [k] = pairIndices(state, "b");
    const [m, n] = pairIndices(state, "c");
    state = flipConcentration(state, i);
    state = flipConcentration(state, k);
    const settled = settleConcentration(state);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    expect(concentrationCardFaceUp(settled, i)).toBe(false);
    expect(concentrationCardFaceUp(settled, k)).toBe(false);
    // Recovery: the same cards can be flipped again, and a new pair matched.
    const recovered = flipConcentration(settled, m);
    expect(recovered.faceUp).toEqual([m]);
    const matched = flipConcentration(recovered, n);
    expect(matched.matched).toEqual(["c"]);
  });

  it("is a no-op with no comparison pending", () => {
    const state = deal(["a", "b"], 2);
    expect(settleConcentration(state)).toBe(state);
    const oneUp = flipConcentration(state, 0);
    expect(settleConcentration(oneUp)).toBe(oneUp);
    // A compared mismatch settles once; settling again changes nothing.
    const [a1] = pairIndices(state, "a");
    const [b1] = pairIndices(state, "b");
    let mismatched = flipConcentration(state, a1);
    mismatched = flipConcentration(mismatched, b1);
    expect(mismatched.faceUp).toHaveLength(2);
    const settled = settleConcentration(mismatched);
    expect(settled.faceUp).toEqual([]);
    expect(settleConcentration(settled)).toBe(settled);
  });
});

describe("the final pair and completion", () => {
  it("is complete only when matched covers every dealt picture", () => {
    let state = deal(["a", "b", "c"], 3);
    expect(concentrationComplete(state)).toBe(false);
    for (const id of ["a", "b"]) {
      const [i, j] = pairIndices(state, id);
      state = flipConcentration(state, i);
      state = flipConcentration(state, j);
    }
    expect(state.matched.sort()).toEqual(["a", "b"]);
    expect(concentrationComplete(state)).toBe(false);
    // The final pair.
    const [i, j] = pairIndices(state, "c");
    state = flipConcentration(state, i);
    expect(concentrationComplete(state)).toBe(false);
    state = flipConcentration(state, j);
    expect(state.matched.sort()).toEqual(["a", "b", "c"]);
    expect(concentrationComplete(state)).toBe(true);
    // Matched cards stay visible at the end.
    for (let index = 0; index < state.cards.length; index += 1) {
      expect(concentrationCardFaceUp(state, index)).toBe(true);
    }
  });

  it("can finish a board that needed mismatch recovery along the way", () => {
    let state = deal(["a", "b"], 2);
    // Deliberately compare a mismatching pair first, settle, then finish.
    const [a1] = pairIndices(state, "a");
    const [b1] = pairIndices(state, "b");
    state = flipConcentration(state, a1);
    state = flipConcentration(state, b1);
    expect(concentrationAwaitingSettlement(state)).toBe(true);
    state = settleConcentration(state);
    for (const id of ["a", "b"]) {
      const [i, j] = pairIndices(state, id);
      state = flipConcentration(state, i);
      state = flipConcentration(state, j);
    }
    expect(concentrationComplete(state)).toBe(true);
  });
});

describe("replay", () => {
  it("a re-deal is a fresh, shuffled board", () => {
    const first = deal(["a", "b", "c", "d"], 4, 7);
    // Play into the first board, then re-deal.
    const [i, j] = pairIndices(first, "a");
    let played = flipConcentration(first, i);
    played = flipConcentration(played, j);
    expect(played.matched).toEqual(["a"]);
    const replayed = deal(["a", "b", "c", "d"], 4, 42);
    expect(replayed.faceUp).toEqual([]);
    expect(replayed.matched).toEqual([]);
    expect(concentrationComplete(replayed)).toBe(false);
    expect(replayed.cards.map((card) => card.key)).not.toEqual(first.cards.map((card) => card.key));
    expect([...replayed.cards.map((card) => card.picture.id)].sort()).toEqual(
      [...first.cards.map((card) => card.picture.id)].sort(),
    );
  });
});

describe("assistive labels", () => {
  it("never names a face-down picture", () => {
    const state = dealConcentration(
      [picture("a", "Alpha"), picture("b", "Beta")],
      2,
      makeRandom(1),
    );
    if (!state.ok) throw new Error("deal refused");
    for (let index = 0; index < state.state.cards.length; index += 1) {
      const label = concentrationCardLabel(state.state, index);
      expect(label).toContain("face down");
      expect(label).not.toContain("Alpha");
      expect(label).not.toContain("Beta");
    }
  });

  it("names a face-up picture and marks a matched one", () => {
    let state = deal(["a", "b"], 2);
    const [i, j] = pairIndices(state, "a");
    state = flipConcentration(state, i);
    expect(concentrationCardLabel(state, i)).toBe(`Card ${i + 1}, a`);
    expect(concentrationCardLabel(state, j)).toContain("face down");
    state = flipConcentration(state, j);
    expect(concentrationCardLabel(state, i)).toBe(`Card ${i + 1}, a, matched`);
    expect(concentrationCardLabel(state, j)).toBe(`Card ${j + 1}, a, matched`);
  });
});
