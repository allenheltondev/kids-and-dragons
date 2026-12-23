/**
 * Creature Concentration deck and state core (#812): deck invariants, rapid
 * taps, mismatch recovery, the final pair, replay and too few pictures.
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

const pic = (id: string, name?: string): ConcentrationPicture => ({
  id,
  name: name ?? id.toUpperCase(),
  art: `/assets/${id}.webp`,
});

const PICTURES: ConcentrationPicture[] = [
  pic("mosshorn", "Mosshorn"),
  pic("embermoth", "Embermoth"),
  pic("bone_crawler", "Bone Crawler"),
  pic("quay_gull", "Harbor Gull"),
  pic("silver_otter", "Silver Otter"),
];

/** A random source that always returns the same value, for deterministic shuffles. */
function fixedRandom(value: number): () => number {
  return () => value;
}

/** A random source that cycles through values, for a deterministic but varying shuffle. */
function cyclingRandom(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length]!;
}

/** Find the indices of the two cards showing a given picture id. */
function indicesOf(state: ConcentrationState, pictureId: string): number[] {
  const out: number[] = [];
  state.cards.forEach((card, index) => {
    if (card.picture.id === pictureId) out.push(index);
  });
  return out;
}

describe("dealConcentration (#812)", () => {
  it("deals exactly two cards per distinct picture, with unique stable keys", () => {
    const result = dealConcentration(PICTURES, 3, fixedRandom(0.5));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { state } = result;

    expect(state.cards).toHaveLength(6); // 3 pairs
    expect(state.faceUp).toEqual([]);
    expect(state.matched).toEqual([]);

    // Every key is unique.
    const keys = state.cards.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);

    // Each dealt picture appears exactly twice.
    const counts = new Map<string, number>();
    for (const card of state.cards) {
      counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
    }
    expect(counts.size).toBe(3);
    for (const count of counts.values()) {
      expect(count).toBe(2);
    }
  });

  it("collapses duplicate picture ids and never mutates the input", () => {
    const input = [pic("a"), pic("b"), pic("a"), pic("c"), pic("b")];
    const snapshot = JSON.stringify(input);
    const result = dealConcentration(input, 3, fixedRandom(0.3));
    expect(JSON.stringify(input)).toBe(snapshot); // input untouched
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 3 distinct pictures (a, b, c), 2 cards each.
    expect(result.state.cards).toHaveLength(6);
    const ids = result.state.cards.map((c) => c.picture.id).sort();
    expect(ids).toEqual(["a", "a", "b", "b", "c", "c"]);
  });

  it("refuses when there are too few distinct pictures, naming needed and have", () => {
    const result = dealConcentration([pic("a"), pic("b")], 3, fixedRandom(0.5));
    expect(result).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
  });

  it("counts distinct pictures by id, so duplicates do not pad the pool", () => {
    // 5 inputs but only 2 distinct ids: asking for 3 pairs must refuse.
    const result = dealConcentration([pic("a"), pic("a"), pic("b"), pic("b"), pic("a")], 3, fixedRandom(0.5));
    expect(result).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
  });

  it("deals exactly the requested pairs when there are more pictures than needed", () => {
    const result = dealConcentration(PICTURES, 2, fixedRandom(0.7));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.cards).toHaveLength(4);
    expect(dealtPictureIds(result.state)).toHaveLength(2);
  });

  it("shuffles: different random sources deal different orders", () => {
    const a = dealConcentration(PICTURES, 5, fixedRandom(0.1));
    const b = dealConcentration(PICTURES, 5, fixedRandom(0.9));
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const orderA = a.state.cards.map((c) => c.key).join(",");
    const orderB = b.state.cards.map((c) => c.key).join(",");
    expect(orderA).not.toBe(orderB);
  });

  it("re-dealing (replay) reshuffles", () => {
    // Deal all 5 pictures so both deals use the same cards; only the order differs.
    const first = dealConcentration(PICTURES, 5, cyclingRandom([0.1, 0.9, 0.3, 0.7, 0.5, 0.2, 0.8, 0.4, 0.6, 0.0]));
    const second = dealConcentration(PICTURES, 5, cyclingRandom([0.9, 0.1, 0.7, 0.3, 0.2, 0.5, 0.4, 0.8, 0.6, 0.0]));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    // Same cards exist in both deals.
    const keysFirst = first.state.cards.map((c) => c.key).sort().join(",");
    const keysSecond = second.state.cards.map((c) => c.key).sort().join(",");
    expect(keysFirst).toBe(keysSecond);
    // But the board order differs between deals.
    const orderFirst = first.state.cards.map((c) => c.key).join(",");
    const orderSecond = second.state.cards.map((c) => c.key).join(",");
    expect(orderFirst).not.toBe(orderSecond);
  });
});

describe("flipConcentration (#812)", () => {
  function dealtState(pairs = 3): ConcentrationState {
    const result = dealConcentration(PICTURES, pairs, fixedRandom(0.42));
    if (!result.ok) throw new Error("deal failed");
    return result.state;
  }

  it("flips a face-down card face-up", () => {
    const state = dealtState();
    const next = flipConcentration(state, 0);
    expect(next.faceUp).toEqual([0]);
    expect(next.matched).toEqual([]);
  });

  it("ignores a double tap on the already-up card", () => {
    const state = dealtState();
    const once = flipConcentration(state, 0);
    const twice = flipConcentration(once, 0);
    expect(twice).toBe(once); // same object: observable state unchanged
    expect(twice.faceUp).toEqual([0]);
  });

  it("ignores flips of a matched card", () => {
    let state = dealtState(2);
    const [i, j] = indicesOf(state, dealtPictureIds(state)[0]!);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!);
    expect(state.matched).toHaveLength(1);
    // Flipping either matched card now changes nothing.
    expect(flipConcentration(state, i!)).toBe(state);
    expect(flipConcentration(state, j!)).toBe(state);
  });

  it("adds a matching second flip to matched and keeps the pair visible", () => {
    let state = dealtState(2);
    const [i, j] = indicesOf(state, dealtPictureIds(state)[0]!);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!);
    expect(state.matched).toEqual([dealtPictureIds(state)[0]!]);
    expect(state.faceUp).toEqual([]); // cleared for the next turn
  });

  it("leaves a mismatching second flip face-up so the child can compare", () => {
    let state = dealtState(3);
    const ids = dealtPictureIds(state);
    const [a] = indicesOf(state, ids[0]!);
    const [b] = indicesOf(state, ids[1]!);
    state = flipConcentration(state, a!);
    state = flipConcentration(state, b!);
    // Both stay face-up: no instant flip-back.
    expect(state.faceUp).toEqual([a!, b!]);
    expect(state.matched).toEqual([]);
  });

  it("ignores extra flips while a mismatch awaits settlement", () => {
    let state = dealtState(3);
    const ids = dealtPictureIds(state);
    const [a] = indicesOf(state, ids[0]!);
    const [b] = indicesOf(state, ids[1]!);
    const [c] = indicesOf(state, ids[2]!);
    state = flipConcentration(state, a!);
    state = flipConcentration(state, b!);
    const comparing = state;
    // Tapping a third card during comparison changes nothing.
    expect(flipConcentration(comparing, c!)).toBe(comparing);
    // Tapping either compared card again changes nothing.
    expect(flipConcentration(comparing, a!)).toBe(comparing);
    expect(flipConcentration(comparing, b!)).toBe(comparing);
  });

  it("ignores out-of-range indices", () => {
    const state = dealtState();
    expect(flipConcentration(state, -1)).toBe(state);
    expect(flipConcentration(state, 999)).toBe(state);
  });

  it("rapid taps on many cards never corrupt the state", () => {
    let state = dealtState(4);
    // Hammer every index twice in a row.
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < state.cards.length; i += 1) {
        state = flipConcentration(state, i);
      }
    }
    // At most two cards are ever face-up, and matched ids are real dealt ids.
    expect(state.faceUp.length).toBeLessThanOrEqual(2);
    const dealt = new Set(dealtPictureIds(state));
    for (const id of state.matched) {
      expect(dealt.has(id)).toBe(true);
    }
    // No index appears twice in faceUp.
    expect(new Set(state.faceUp).size).toBe(state.faceUp.length);
  });
});

describe("settleConcentration (#812)", () => {
  function mismatchState(): ConcentrationState {
    let state = dealConcentration(PICTURES, 3, fixedRandom(0.42)) as { ok: true; state: ConcentrationState };
    if (!state.ok) throw new Error("deal failed");
    let s = state.state;
    const ids = dealtPictureIds(s);
    const [a] = indicesOf(s, ids[0]!);
    const [b] = indicesOf(s, ids[1]!);
    s = flipConcentration(s, a!);
    s = flipConcentration(s, b!);
    return s;
  }

  it("turns a compared mismatch back face-down", () => {
    const state = mismatchState();
    expect(state.faceUp).toHaveLength(2);
    const settled = settleConcentration(state);
    expect(settled.faceUp).toEqual([]);
    expect(settled.matched).toEqual([]);
    // The cards themselves are unchanged; only faceUp cleared.
    expect(settled.cards).toEqual(state.cards);
  });

  it("is a no-op when nothing is face-up", () => {
    const result = dealConcentration(PICTURES, 3, fixedRandom(0.42));
    if (!result.ok) throw new Error("deal failed");
    expect(settleConcentration(result.state)).toBe(result.state);
  });

  it("is a no-op when only one card is face-up", () => {
    const result = dealConcentration(PICTURES, 3, fixedRandom(0.42));
    if (!result.ok) throw new Error("deal failed");
    const one = flipConcentration(result.state, 0);
    expect(settleConcentration(one)).toBe(one);
  });

  it("is a no-op after a match (faceUp already cleared)", () => {
    let state = dealConcentration(PICTURES, 2, fixedRandom(0.42));
    if (!state.ok) throw new Error("deal failed");
    let s = state.state;
    const [i, j] = indicesOf(s, dealtPictureIds(s)[0]!);
    s = flipConcentration(s, i!);
    s = flipConcentration(s, j!);
    expect(s.faceUp).toEqual([]);
    expect(settleConcentration(s)).toBe(s);
  });

  it("mismatch recovery: after settling, the same cards can be flipped again", () => {
    let state = mismatchState();
    const [a, b] = state.faceUp;
    state = settleConcentration(state);
    expect(state.faceUp).toEqual([]);
    // The child can flip the same card again now.
    const reflip = flipConcentration(state, a!);
    expect(reflip.faceUp).toEqual([a!]);
    expect(flipConcentration(reflip, b!)).not.toBe(reflip);
  });
});

describe("completion and replay (#812)", () => {
  it("is complete when matched covers every dealt picture", () => {
    let result = dealConcentration(PICTURES, 2, fixedRandom(0.42));
    if (!result.ok) throw new Error("deal failed");
    let state = result.state;
    expect(concentrationComplete(state)).toBe(false);

    for (const id of dealtPictureIds(state)) {
      const [i, j] = indicesOf(state, id);
      state = flipConcentration(state, i!);
      state = flipConcentration(state, j!);
    }
    expect(concentrationComplete(state)).toBe(true);
    expect(state.matched).toHaveLength(2);
  });

  it("the final pair completes the board", () => {
    let result = dealConcentration(PICTURES, 3, fixedRandom(0.42));
    if (!result.ok) throw new Error("deal failed");
    let state = result.state;
    const ids = dealtPictureIds(state);
    // Match all but the last pair.
    for (const id of ids.slice(0, -1)) {
      const [i, j] = indicesOf(state, id);
      state = flipConcentration(state, i!);
      state = flipConcentration(state, j!);
    }
    expect(concentrationComplete(state)).toBe(false);
    // The final pair.
    const [i, j] = indicesOf(state, ids[ids.length - 1]!);
    state = flipConcentration(state, i!);
    state = flipConcentration(state, j!);
    expect(concentrationComplete(state)).toBe(true);
  });

  it("replay is a fresh deal: new shuffle, empty faceUp and matched", () => {
    const first = dealConcentration(PICTURES, 3, fixedRandom(0.11));
    const replay = dealConcentration(PICTURES, 3, fixedRandom(0.99));
    expect(first.ok).toBe(true);
    expect(replay.ok).toBe(true);
    if (!first.ok || !replay.ok) return;
    expect(replay.state.faceUp).toEqual([]);
    expect(replay.state.matched).toEqual([]);
    expect(replay.state.cards).toHaveLength(6);
  });

  it("a full playthrough: deal, mismatch, settle, recover, finish", () => {
    let result = dealConcentration(PICTURES, 3, cyclingRandom([0.2, 0.8, 0.4, 0.6, 0.1, 0.9, 0.3, 0.7, 0.5, 0.0, 1.0, 0.25]));
    if (!result.ok) throw new Error("deal failed");
    let state = result.state;
    const ids = dealtPictureIds(state);

    // Deliberately mismatch the first two pictures.
    const [a] = indicesOf(state, ids[0]!);
    const [b] = indicesOf(state, ids[1]!);
    state = flipConcentration(state, a!);
    state = flipConcentration(state, b!);
    expect(state.faceUp).toHaveLength(2);
    expect(state.matched).toEqual([]);

    // Settle the mismatch and confirm recovery.
    state = settleConcentration(state);
    expect(state.faceUp).toEqual([]);

    // Now match every pair properly.
    for (const id of ids) {
      const [i, j] = indicesOf(state, id);
      state = flipConcentration(state, i!);
      state = flipConcentration(state, j!);
    }
    expect(concentrationComplete(state)).toBe(true);
    expect(state.matched.sort()).toEqual([...ids].sort());
  });
});

describe("too few pictures (#812)", () => {
  it("refuses an empty pool", () => {
    expect(dealConcentration([], 2, fixedRandom(0.5))).toEqual({
      ok: false,
      reason: "too-few-pictures",
      needed: 2,
      have: 0,
    });
  });

  it("refuses one picture when two pairs are asked", () => {
    expect(dealConcentration([pic("only")], 2, fixedRandom(0.5))).toEqual({
      ok: false,
      reason: "too-few-pictures",
      needed: 2,
      have: 1,
    });
  });

  it("never pads with invented pictures and never silently caps", () => {
    // Asking for 5 pairs from 3 pictures refuses rather than dealing 3.
    const result = dealConcentration(PICTURES.slice(0, 3), 5, fixedRandom(0.5));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("too-few-pictures");
    expect(result.needed).toBe(5);
    expect(result.have).toBe(3);
  });
});
