/**
 * Creature Concentration (#812): deck invariants, rapid taps, mismatch
 * recovery, the final pair, replay and too few pictures.
 */

import { describe, expect, it } from "vitest";
import type { CampGameEntry } from "./camp-game-catalog";
import {
  concentrationBoardSizes,
  concentrationCardLabel,
  dealConcentration,
  flipConcentration,
  replayConcentration,
  settleConcentration,
  type ConcentrationState,
} from "./concentration";

const picture = (n: number): CampGameEntry => ({
  id: `creature.${n}`,
  kind: "creature",
  name: `Creature ${n}`,
  art: `/art/${n}.png`,
  source: "household",
});
const pictures = (count: number): CampGameEntry[] => Array.from({ length: count }, (_, i) => picture(i));

/** Deterministic rng: a seeded LCG, so shuffles are reproducible. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(count = 8, pairs = 3, seed = 7): ConcentrationState {
  const deal = dealConcentration(pictures(count), pairs, seeded(seed));
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const indicesOf = (state: ConcentrationState, pictureId: string): number[] =>
  state.cards.flatMap((card, index) => (card.picture.id === pictureId ? [index] : []));

describe("dealing (#812)", () => {
  it("deals exactly two cards per distinct picture, on the smallest board by default", () => {
    const state = dealt(10);
    expect(state.cards).toHaveLength(6);
    const counts = new Map<string, number>();
    for (const card of state.cards) counts.set(card.picture.id, (counts.get(card.picture.id) ?? 0) + 1);
    expect([...counts.values()]).toEqual([2, 2, 2]);
    expect(new Set(state.cards.map((c) => c.key)).size).toBe(6);
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });

  it("offers larger boards only as discoveries allow", () => {
    expect(concentrationBoardSizes(pictures(2))).toEqual([]);
    expect(concentrationBoardSizes(pictures(3))).toEqual([3]);
    expect(concentrationBoardSizes(pictures(7))).toEqual([3, 6]);
    expect(concentrationBoardSizes(pictures(20))).toEqual([3, 6, 8]);
    expect(dealt(20, 8).cards).toHaveLength(16);
  });

  it("refuses too few pictures instead of padding with undiscovered ones", () => {
    expect(dealConcentration(pictures(2))).toEqual({ ok: false, reason: "too-few-pictures", needed: 3, have: 2 });
    expect(dealConcentration([], 3)).toMatchObject({ ok: false, have: 0 });
    // Duplicates and pictureless entries do not count toward a board.
    const dupes = [picture(0), picture(0), { ...picture(1), art: "/art/0.png" }, { ...picture(2), art: null }];
    expect(dealConcentration(dupes, 3)).toMatchObject({ ok: false, have: 1 });
  });

  it("shuffles on replay, away from the board just played", () => {
    const pool = pictures(8);
    const first = dealt(8, 6, 3);
    const replay = replayConcentration(pool, first, seeded(99));
    if (!replay.ok) throw new Error("expected a replay");
    expect(replay.state.cards).toHaveLength(12);
    expect(replay.state.cards.map((c) => c.key)).not.toEqual(first.cards.map((c) => c.key));
    expect(replay.state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });
});

describe("flipping (#812)", () => {
  it("ignores double taps on one card and taps on matched cards", () => {
    const state = dealt();
    const [a, b] = indicesOf(state, state.cards[0]!.picture.id) as [number, number];
    const oneUp = flipConcentration(state, a);
    expect(oneUp.faceUp).toEqual([a]);
    expect(flipConcentration(oneUp, a)).toBe(oneUp); // double tap: same state
    const matched = flipConcentration(oneUp, b);
    expect(matched.matched).toEqual([state.cards[0]!.picture.id]);
    expect(flipConcentration(matched, a)).toBe(matched);
    expect(flipConcentration(matched, 999)).toBe(matched);
  });

  it("holds a mismatch up for comparing, ignores extra flips, then turns it back", () => {
    const state = dealt();
    const first = 0;
    const other = state.cards.findIndex((card) => card.picture.id !== state.cards[0]!.picture.id);
    const comparing = flipConcentration(flipConcentration(state, first), other);
    expect(comparing.phase).toBe("comparing");
    expect(comparing.faceUp).toEqual([first, other]);
    const third = state.cards.findIndex((_, index) => index !== first && index !== other);
    expect(flipConcentration(comparing, third)).toBe(comparing); // extra flip ignored
    expect(flipConcentration(comparing, first)).toBe(comparing);
    const settled = settleConcentration(comparing);
    expect(settled).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(settleConcentration(settled)).toBe(settled); // settling twice is a no-op
    // And the same cards can be tried again after recovery.
    expect(flipConcentration(settled, first).faceUp).toEqual([first]);
  });

  it("keeps matches visible and wins on the final pair", () => {
    let state = dealt(3, 3, 5);
    for (const id of [...new Set(state.cards.map((c) => c.picture.id))]) {
      const [a, b] = indicesOf(state, id) as [number, number];
      state = flipConcentration(flipConcentration(state, a), b);
    }
    expect(state.phase).toBe("won");
    expect(state.matched).toHaveLength(3);
    expect(flipConcentration(state, 0)).toBe(state);
  });

  it("never mutates the state or pictures it was given (no gameplay writes)", () => {
    const pool = pictures(8);
    const poolBefore = JSON.stringify(pool);
    const state = dealt();
    const before = JSON.stringify(state);
    flipConcentration(flipConcentration(state, 0), 1);
    settleConcentration(state);
    replayConcentration(pool, state, seeded(1));
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(pool)).toBe(poolBefore);
  });

  it("keeps face-down names out of assistive labels", () => {
    const state = dealt();
    for (let index = 0; index < state.cards.length; index++) {
      expect(concentrationCardLabel(state, index)).toBe(`Face-down card ${index + 1}`);
      expect(concentrationCardLabel(state, index)).not.toContain(state.cards[index]!.picture.name);
    }
    const [a, b] = indicesOf(state, state.cards[0]!.picture.id) as [number, number];
    const up = flipConcentration(state, a);
    expect(concentrationCardLabel(up, a)).toBe(state.cards[a]!.picture.name);
    const matched = flipConcentration(up, b);
    expect(concentrationCardLabel(matched, a)).toBe(`${state.cards[a]!.picture.name}, matched`);
  });
});
