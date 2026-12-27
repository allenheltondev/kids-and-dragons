/**
 * Habitat Concentration (#813): which boards are dealable, which are refused,
 * matching, explanations, and a fresh deal after a partial round.
 */

import { describe, expect, it } from "vitest";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatCardLabel,
  habitatMatchExplanation,
  habitatModeAvailable,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";

const relationship = (n: number, over: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `creature.${n}`, name: `Creature ${n}`, art: `/art/c${n}.png` },
  habitat: { id: `biome.${n}`, name: `Home ${n}`, art: `/art/h${n}.png` },
  explanation: `Creature ${n} lives in Home ${n}.`,
  ...over,
});
const relationships = (count: number): HabitatRelationship[] => Array.from({ length: count }, (_, i) => relationship(i));
const creatureIds = (list: readonly HabitatRelationship[]) => list.map((r) => r.creature.id);

function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(count = 3, seed = 7): HabitatConcentrationState {
  const deal = dealHabitatConcentration(relationships(count), { random: seeded(seed) });
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const pairOf = (state: HabitatConcentrationState, pairId: string): [number, number] =>
  state.cards.flatMap((card, index) => (card.pairId === pairId ? [index] : [])) as [number, number];

describe("eligible relationships (#813)", () => {
  it("keeps authored relationships with both pictures, both discovered", () => {
    expect(creatureIds(unambiguousHabitatPairs(relationships(3)))).toEqual(["creature.0", "creature.1", "creature.2"]);
    expect(habitatModeAvailable(relationships(2))).toBe(true);
    expect(habitatModeAvailable(relationships(1))).toBe(false);
  });

  it("drops locked homes and creatures, blank explanations and missing pictures", () => {
    const list = [
      relationship(0),
      relationship(1, { habitatDiscovered: false }),
      relationship(2, { creatureDiscovered: false }),
      relationship(3, { explanation: "  " }),
      relationship(4, { habitat: { id: "biome.4", name: "Home 4", art: null } }),
      relationship(5, { creature: { id: "creature.5", name: "Creature 5", art: null } }),
    ];
    expect(creatureIds(unambiguousHabitatPairs(list))).toEqual(["creature.0"]);
    expect(habitatModeAvailable(list)).toBe(false);
    expect(dealHabitatConcentration(list)).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 1 });
  });

  it("excludes both creatures that share a displayed home, and a creature with two homes", () => {
    const shared = relationship(1, { habitat: relationship(0).habitat });
    expect(creatureIds(unambiguousHabitatPairs([relationship(0), shared, relationship(2)]))).toEqual(["creature.2"]);
    const twoHomes = relationship(1, { creature: relationship(0).creature });
    expect(creatureIds(unambiguousHabitatPairs([relationship(0), twoHomes, relationship(2)]))).toEqual(["creature.2"]);
  });

  it("excludes pictures that would look alike on two cards", () => {
    const sameArt = relationship(1, { habitat: { id: "biome.1", name: "Home 1", art: "/art/c0.png" } });
    expect(creatureIds(unambiguousHabitatPairs([relationship(0), sameArt, relationship(2)]))).toEqual(["creature.2"]);
    const itself = relationship(3, { habitat: { id: "biome.3", name: "Home 3", art: "/art/c3.png" } });
    expect(unambiguousHabitatPairs([itself])).toEqual([]);
  });

  it("lets a locked rival leave the discovered creature its home", () => {
    const rival = relationship(1, { habitat: relationship(0).habitat, creatureDiscovered: false });
    expect(creatureIds(unambiguousHabitatPairs([relationship(0), rival]))).toEqual(["creature.0"]);
  });
});

describe("dealing (#813)", () => {
  it("deals three pairs by default, each a creature card and a home card", () => {
    const state = dealt(8);
    expect(state.cards).toHaveLength(6);
    for (const pairId of new Set(state.cards.map((c) => c.pairId))) {
      expect(pairOf(state, pairId).map((i) => state.cards[i]!.side).sort()).toEqual(["creature", "habitat"]);
    }
    expect(new Set(state.cards.map((c) => c.key)).size).toBe(6);
    expect(state).toMatchObject({ faceUp: [], matched: [] });
    expect(state.rule).toMatch(/creature.*home/i);
    expect(state.rule).not.toMatch(/Creature \d|Home \d/);
  });

  it("deals two when only two are available, and never pads or caps an asked-for size", () => {
    expect(dealt(2).cards).toHaveLength(4);
    expect(dealHabitatConcentration(relationships(3), { pairs: 4 })).toEqual({
      ok: false, reason: "too-few-pairs", needed: 4, have: 3,
    });
    const five = dealHabitatConcentration(relationships(5), { pairs: 5 });
    expect(five.ok && five.state.cards).toHaveLength(10);
  });
});

describe("playing (#813)", () => {
  it("ignores double taps, holds a mismatch for comparing, then turns it back", () => {
    const state = dealt();
    const other = state.cards.findIndex((card) => card.pairId !== state.cards[0]!.pairId);
    const oneUp = flipHabitatConcentration(state, 0);
    expect(flipHabitatConcentration(oneUp, 0)).toBe(oneUp);
    const comparing = flipHabitatConcentration(oneUp, other);
    expect(comparing.faceUp).toEqual([0, other]);
    const third = state.cards.findIndex((_, index) => index !== 0 && index !== other);
    expect(flipHabitatConcentration(comparing, third)).toBe(comparing);
    const settled = settleHabitatConcentration(comparing);
    expect(settled).toMatchObject({ faceUp: [], matched: [] });
    expect(settleHabitatConcentration(settled)).toBe(settled);
  });

  it("explains a match only once it is made, and keeps it", () => {
    const state = dealt();
    const pairId = state.cards[0]!.pairId;
    expect(habitatMatchExplanation(state, pairId)).toBeNull();
    const [a, b] = pairOf(state, pairId);
    const matched = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    const n = pairId.split("+")[0]!.split(".")[1];
    expect(habitatMatchExplanation(matched, pairId)).toBe(`Creature ${n} lives in Home ${n}.`);
    expect(matched.matched).toEqual([pairId]);
    expect(flipHabitatConcentration(matched, a)).toBe(matched);
    expect(habitatMatchExplanation(matched, "nobody+nowhere")).toBeNull();
  });

  it("is won on the final pair, deals afresh, and never mutates its input", () => {
    const list = relationships(3);
    const before = JSON.stringify(list);
    const first = dealHabitatConcentration(list, { random: seeded(2) });
    if (!first.ok) throw new Error("expected a deal");
    let state = first.state;
    for (const pairId of new Set(state.cards.map((c) => c.pairId))) {
      const [a, b] = pairOf(state, pairId);
      const snapshot = JSON.stringify(state);
      const next = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
      expect(JSON.stringify(state)).toBe(snapshot);
      state = next;
    }
    expect(state.phase).toBe("won");
    const again = dealHabitatConcentration(list, { random: seeded(2) });
    expect(again.ok && again.state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(JSON.stringify(list)).toBe(before);
  });

  it("keeps face-down names out of assistive labels", () => {
    const state = dealt();
    state.cards.forEach((_, index) => expect(habitatCardLabel(state, index)).toBe(`Face-down card ${index + 1}`));
    const up = flipHabitatConcentration(state, 0);
    expect(habitatCardLabel(up, 0)).toContain(state.cards[0]!.picture.name);
  });
});
