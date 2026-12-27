/**
 * Creature homes (#813): valid and ambiguous boards, locked homes, turning
 * cards, and what the household's discoveries let the authored pairs deal.
 */

import { describe, expect, it } from "vitest";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatCardLabel,
  habitatMatchExplanation,
  habitatModeAvailable,
  replayHabitatConcentration,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";

const pair = (n: number, over: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `creature.${n}`, name: `Creature ${n}`, art: `/art/creature-${n}.png` },
  habitat: { id: `biome.${n}`, name: `Home ${n}`, art: `/art/home-${n}.png` },
  explanation: `Creature ${n} lives in Home ${n}.`,
  ...over,
});
const pairs = (count: number): HabitatRelationship[] => Array.from({ length: count }, (_, i) => pair(i));
const ids = (relationships: HabitatRelationship[]): string[] => relationships.map((r) => r.creature.id);

/** Deterministic rng: a seeded LCG, so shuffles are reproducible. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(count = 5): HabitatConcentrationState {
  const deal = dealHabitatConcentration(pairs(count), { random: seeded(7) });
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const indicesOf = (state: HabitatConcentrationState, pairId: string): [number, number] =>
  state.cards.flatMap((card, index) => (card.pairId === pairId ? [index] : [])) as [number, number];

describe("which pairs may be dealt (#813)", () => {
  it("deals a valid board: each card has exactly one partner, a creature and its home", () => {
    const state = dealt();
    expect(state.cards).toHaveLength(6);
    for (const card of state.cards) {
      const partners = state.cards.filter((other) => other.pairId === card.pairId && other !== card);
      expect(partners).toHaveLength(1);
      expect(partners[0]!.side).not.toBe(card.side);
      expect(card.picture.id.startsWith(card.side === "creature" ? "creature." : "biome.")).toBe(true);
    }
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });

  it("excludes both creatures that share a displayed home", () => {
    const shared = pair(1, { habitat: pair(0).habitat });
    expect(ids(unambiguousHabitatPairs([pair(0), shared, pair(2)]))).toEqual(["creature.2"]);
  });

  it("excludes a creature with two homes, and any two cards that look alike", () => {
    const twoHomes = pair(0, { habitat: pair(9).habitat });
    expect(ids(unambiguousHabitatPairs([pair(0), twoHomes, pair(2)]))).toEqual(["creature.2"]);
    const lookAlike = pair(1, { habitat: { ...pair(1).habitat, art: pair(0).habitat.art } });
    expect(ids(unambiguousHabitatPairs([pair(0), lookAlike, pair(2)]))).toEqual(["creature.2"]);
    const crossed = pair(1, { habitat: { ...pair(1).habitat, art: pair(0).creature.art } });
    expect(ids(unambiguousHabitatPairs([pair(0), crossed, pair(2)]))).toEqual(["creature.2"]);
  });

  it("leaves out locked homes and creatures, blank explanations and missing pictures", () => {
    const rejected = [
      pair(1, { habitatDiscovered: false }),
      pair(2, { creatureDiscovered: false }),
      pair(3, { explanation: "  " }),
      pair(4, { creature: { ...pair(4).creature, art: null } }),
      pair(5, { habitat: { ...pair(5).habitat, art: null } }),
    ];
    expect(ids(unambiguousHabitatPairs([pair(0), ...rejected]))).toEqual(["creature.0"]);
    expect(habitatModeAvailable([pair(0), ...rejected])).toBe(false);
    expect(habitatModeAvailable([pair(0), pair(6)])).toBe(true);
  });

  it("deals three pairs, two when only two exist, and refuses rather than pads or shrinks", () => {
    const two = dealHabitatConcentration(pairs(2));
    expect(two.ok && two.state.cards).toHaveLength(4);
    expect(dealHabitatConcentration(pairs(1))).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 1 });
    expect(dealHabitatConcentration(pairs(3), { pairs: 4 })).toEqual({ ok: false, reason: "too-few-pairs", needed: 4, have: 3 });
    expect(dealHabitatConcentration(pairs(3), { pairs: 1 })).toMatchObject({ ok: false, needed: 2 });
    const four = dealHabitatConcentration(pairs(5), { pairs: 4 });
    expect(four.ok && four.state.cards).toHaveLength(8);
  });

  it("states the rule without naming a creature", () => {
    const state = dealt();
    expect(state.rule).toMatch(/creature.*home/i);
    expect(state.rule).not.toMatch(/Creature \d|Home \d/);
  });
});

describe("turning cards (#813)", () => {
  it("matches a creature with its home and only then explains it", () => {
    const state = dealt();
    const { pairId } = state.cards[0]!;
    const [a, b] = indicesOf(state, pairId);
    const oneUp = flipHabitatConcentration(state, a);
    expect(flipHabitatConcentration(oneUp, a)).toBe(oneUp);
    expect(habitatMatchExplanation(oneUp, pairId)).toBeNull();
    const matched = flipHabitatConcentration(oneUp, b);
    expect(matched.matched).toEqual([pairId]);
    expect(habitatMatchExplanation(matched, pairId)).toMatch(/lives in Home/);
    expect(flipHabitatConcentration(matched, a)).toBe(matched);
    expect(habitatCardLabel(matched, a)).toBe(`${matched.cards[a]!.picture.name}, matched`);
  });

  it("holds a mismatch up, ignores a third flip, then settles", () => {
    const state = dealt();
    const other = state.cards.findIndex((card) => card.pairId !== state.cards[0]!.pairId);
    const comparing = flipHabitatConcentration(flipHabitatConcentration(state, 0), other);
    expect(comparing).toMatchObject({ phase: "comparing", faceUp: [0, other], matched: [] });
    const third = state.cards.findIndex((_, i) => i !== 0 && i !== other);
    expect(flipHabitatConcentration(comparing, third)).toBe(comparing);
    const settled = settleHabitatConcentration(comparing);
    expect(settled).toMatchObject({ phase: "playing", faceUp: [], matched: [] });
    expect(settleHabitatConcentration(settled)).toBe(settled);
  });

  it("wins on the last pair, and a fresh deal carries nothing over", () => {
    let state = dealt(3);
    for (const id of new Set(state.cards.map((card) => card.pairId))) {
      const [a, b] = indicesOf(state, id);
      state = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    }
    expect(state.phase).toBe("won");
    const again = replayHabitatConcentration(pairs(3), state, seeded(99));
    expect(again.ok && again.state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });

  it("never mutates what it was given, and hides names on face-down cards", () => {
    const relationships = pairs(3);
    const before = JSON.stringify(relationships);
    const deal = dealHabitatConcentration(relationships, { random: seeded(1) });
    if (!deal.ok) throw new Error("expected a deal");
    const snapshot = JSON.stringify(deal.state);
    flipHabitatConcentration(flipHabitatConcentration(deal.state, 0), 1);
    expect(JSON.stringify(relationships)).toBe(before);
    expect(JSON.stringify(deal.state)).toBe(snapshot);
    expect(habitatCardLabel(deal.state, 0)).toBe("Face-down card 1");
  });
});

describe("authored pairs seen through discoveries (#813)", () => {
  const found = (id: string, name: string) => ({
    id, kind: "creature" as const, name, art: `/art/${id}.png`, source: "household" as const,
  });

  it("locks each side the household has not discovered, and leaks nothing about it", () => {
    const relationships = habitatRelationships({
      creatures: [found("creature.cloud_whale", "Cloud Whale"), found("creature.mosshorn", "Mosshorn")],
      settings: [found("biome.sky_islands", "Sky Islands")],
    });
    const open = relationships.filter((r) => r.creatureDiscovered && r.habitatDiscovered);
    expect(ids(open)).toEqual(["creature.cloud_whale"]);
    const locked = relationships.find((r) => r.creature.id === "creature.mosshorn")!;
    expect(locked.habitatDiscovered).toBe(false);
    expect(locked.habitat).toEqual({ id: "location.mosshome", name: "", art: null });
    expect(habitatModeAvailable(relationships)).toBe(false);
  });
});
