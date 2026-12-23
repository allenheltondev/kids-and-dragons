/**
 * Habitat Concentration (#813): authored references validated against the
 * real content, valid and ambiguous boards, locked homes, refusals, rapid
 * taps, mismatch recovery, explanations only after a match, and fresh deals
 * when switching modes after a partial round.
 */

import { describe, expect, it } from "vitest";
import fieldGuide from "../../../../content/field-guide.json";
import {
  HABITAT_CONCENTRATION_RULE,
  HABITAT_DEFAULT_PAIRS,
  HABITAT_MIN_PAIRS,
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  habitatModeAvailable,
  isHabitatCardFaceUp,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";
import { HABITAT_RELATIONSHIPS } from "./habitat-relationships";

const guide = fieldGuide as unknown as {
  entries: Record<string, { id: string; category: string; title: string; art?: string | null }>;
};

/** A synthetic relationship with distinct ids and pictures per index. */
const relationship = (n: number, overrides: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `creature.${n}`, name: `Creature ${n}`, art: `/art/creature-${n}.png` },
  habitat: { id: `biome.${n}`, name: `Home ${n}`, art: `/art/home-${n}.png` },
  explanation: `Creature ${n} lives in Home ${n}.`,
  ...overrides,
});
const relationships = (count: number): HabitatRelationship[] =>
  Array.from({ length: count }, (_, i) => relationship(i));

/** Deterministic rng: a seeded LCG, so shuffles are reproducible. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(count = 8, pairs?: number, seed = 7): HabitatConcentrationState {
  const deal = dealHabitatConcentration(relationships(count), { pairs, random: seeded(seed) });
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const indicesOf = (state: HabitatConcentrationState, pairId: string): number[] =>
  state.cards.flatMap((card, index) => (card.pairId === pairId ? [index] : []));

describe("authored references against existing content (#813)", () => {
  it("names real field guide entries with their real names and pictures", () => {
    expect(HABITAT_RELATIONSHIPS.length).toBeGreaterThanOrEqual(HABITAT_MIN_PAIRS);
    for (const rel of HABITAT_RELATIONSHIPS) {
      const creature = guide.entries[rel.creature.id];
      expect(creature, rel.creature.id).toBeDefined();
      expect(creature!.category).toBe("creatures");
      expect(creature!.title).toBe(rel.creature.name);
      expect(creature!.art).toBe(rel.creature.art);
      const habitat = guide.entries[rel.habitat.id];
      expect(habitat, rel.habitat.id).toBeDefined();
      expect(habitat!.category).toBe("places");
      expect(habitat!.title).toBe(rel.habitat.name);
      expect(habitat!.art).toBe(rel.habitat.art);
      expect(rel.explanation.trim().length).toBeGreaterThan(0);
    }
  });

  it("is fully dealable as shipped: one creature and one home per pair", () => {
    const pairs = unambiguousHabitatPairs(HABITAT_RELATIONSHIPS);
    expect(pairs).toHaveLength(HABITAT_RELATIONSHIPS.length);
    expect(habitatModeAvailable(HABITAT_RELATIONSHIPS)).toBe(true);
    const creatureIds = HABITAT_RELATIONSHIPS.map((r) => r.creature.id);
    const habitatIds = HABITAT_RELATIONSHIPS.map((r) => r.habitat.id);
    expect(new Set(creatureIds).size).toBe(creatureIds.length);
    expect(new Set(habitatIds).size).toBe(habitatIds.length);
  });

  it("deals a real board from the authored relationships", () => {
    const deal = dealHabitatConcentration(HABITAT_RELATIONSHIPS, { random: seeded(3) });
    if (!deal.ok) throw new Error("expected a deal");
    expect(deal.state.cards).toHaveLength(HABITAT_DEFAULT_PAIRS * 2);
    expect(deal.state.matched).toEqual([]);
    expect(deal.state.faceUp).toEqual([]);
  });
});

describe("dealing (#813)", () => {
  it("deals one creature card and one home card per pair, smallest board by default", () => {
    const state = dealt(10);
    expect(state.cards).toHaveLength(HABITAT_DEFAULT_PAIRS * 2);
    const byPair = new Map<string, string[]>();
    for (const card of state.cards) {
      const sides = byPair.get(card.pairId) ?? [];
      sides.push(card.side);
      byPair.set(card.pairId, sides);
    }
    expect(byPair.size).toBe(HABITAT_DEFAULT_PAIRS);
    for (const sides of byPair.values()) expect(sides.sort()).toEqual(["creature", "habitat"]);
    expect(new Set(state.cards.map((c) => c.key)).size).toBe(state.cards.length);
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(state.rule).toBe(HABITAT_CONCENTRATION_RULE);
  });

  it("settles for two pairs when only two are available, and refuses below that", () => {
    const two = dealHabitatConcentration(relationships(2), { random: seeded(1) });
    if (!two.ok) throw new Error("expected a deal");
    expect(two.state.cards).toHaveLength(4);
    expect(dealHabitatConcentration(relationships(1))).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: HABITAT_MIN_PAIRS,
      have: 1,
    });
    expect(dealHabitatConcentration([])).toMatchObject({ ok: false, have: 0 });
  });

  it("deals exactly the explicit pair count, never padding or silently capping", () => {
    expect(dealt(8, 2).cards).toHaveLength(4);
    expect(dealt(8, 5).cards).toHaveLength(10);
    expect(dealHabitatConcentration(relationships(8), { pairs: 9 })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 9,
      have: 8,
    });
    // An explicit request above what exists is refused, not capped to the default.
    expect(dealHabitatConcentration(relationships(2), { pairs: 3 })).toMatchObject({
      ok: false,
      needed: 3,
      have: 2,
    });
    // Below the minimum board is refused the same way.
    expect(dealHabitatConcentration(relationships(8), { pairs: 1 })).toMatchObject({
      ok: false,
      reason: "too-few-pairs",
      needed: HABITAT_MIN_PAIRS,
    });
    expect(dealHabitatConcentration(relationships(8), { pairs: Number.NaN })).toMatchObject({
      ok: false,
      reason: "too-few-pairs",
    });
  });

  it("explains the rule before play without naming any creature on the board", () => {
    const pool = relationships(6);
    const state = dealt(6);
    expect(state.rule.trim().length).toBeGreaterThan(0);
    for (const rel of pool) {
      expect(state.rule).not.toContain(rel.creature.name);
    }
  });
});

describe("unambiguous pairs (#813)", () => {
  it("keeps valid relationships in input order", () => {
    const pool = relationships(4);
    expect(unambiguousHabitatPairs(pool)).toEqual(pool);
  });

  it("excludes both creatures when two share one displayed home", () => {
    const shared = relationships(2).map((rel, i) => ({
      ...rel,
      habitat: { id: "biome.shared", name: "Shared Home", art: `/art/shared-${i}.png` },
    }));
    // Distinct pictures, but one displayed home: neither pair is defensible.
    expect(unambiguousHabitatPairs(shared)).toEqual([]);
    expect(habitatModeAvailable(shared)).toBe(false);
    // The same home picture with distinct ids collides on art as well.
    const sameArt = relationships(2).map((rel) => ({
      ...rel,
      habitat: { ...rel.habitat, art: "/art/shared.png" },
    }));
    expect(unambiguousHabitatPairs(sameArt)).toEqual([]);
  });

  it("excludes both homes when one creature claims two", () => {
    const base = relationship(0);
    const twoHomes = [
      base,
      { ...base, habitat: { id: "biome.other", name: "Other Home", art: "/art/other.png" } },
    ];
    expect(unambiguousHabitatPairs(twoHomes)).toEqual([]);
  });

  it("excludes unauthored relationships: blank explanation, missing picture, blank id", () => {
    const pool = [
      relationship(0),
      relationship(1, { explanation: "   " }),
      relationship(2, { creature: { ...relationship(2).creature, art: null } }),
      relationship(3, { habitat: { ...relationship(3).habitat, art: "" } }),
      relationship(4, { creature: { ...relationship(4).creature, id: " " } }),
    ];
    expect(unambiguousHabitatPairs(pool).map((r) => r.creature.id)).toEqual(["creature.0"]);
  });

  it("excludes a pair whose two cards show the same picture", () => {
    const rel = relationship(0);
    const samePicture = { ...rel, habitat: { ...rel.habitat, art: rel.creature.art } };
    expect(unambiguousHabitatPairs([samePicture, relationship(1)])).toEqual([relationship(1)]);
  });

  it("excludes both relationships whose card pictures collide", () => {
    const a = relationship(0);
    const b = { ...relationship(1), habitat: { ...relationship(1).habitat, art: a.creature.art } };
    expect(unambiguousHabitatPairs([a, b, relationship(2)])).toEqual([relationship(2)]);
  });
});

describe("locked homes (#813)", () => {
  it("locks a pair when either side is undiscovered, and deals the rest", () => {
    const pool = [
      relationship(0),
      relationship(1, { creatureDiscovered: false }),
      relationship(2, { habitatDiscovered: false }),
      relationship(3, { creatureDiscovered: true, habitatDiscovered: true }),
    ];
    expect(unambiguousHabitatPairs(pool).map((r) => r.creature.id)).toEqual([
      "creature.0",
      "creature.3",
    ]);
    expect(habitatModeAvailable(pool)).toBe(true);
    expect(habitatModeAvailable(pool.slice(1, 3))).toBe(false);
  });

  it("does not let a locked relationship exclude a usable one sharing its ids", () => {
    const usable = relationship(0);
    const lockedDuplicate = { ...relationship(0), habitatDiscovered: false };
    expect(unambiguousHabitatPairs([usable, lockedDuplicate])).toEqual([usable]);
  });
});

describe("flipping (#813)", () => {
  it("ignores double taps, matched cards, bad indices and extra flips while comparing", () => {
    const state = dealt();
    const pairId = state.cards[0]!.pairId;
    const [a, b] = indicesOf(state, pairId) as [number, number];
    const oneUp = flipHabitatConcentration(state, a);
    expect(oneUp.faceUp).toEqual([a]);
    expect(flipHabitatConcentration(oneUp, a)).toBe(oneUp); // double tap: same state
    expect(flipHabitatConcentration(oneUp, 999)).toBe(oneUp);
    expect(flipHabitatConcentration(oneUp, -1)).toBe(oneUp);
    const matched = flipHabitatConcentration(oneUp, b);
    expect(matched.matched).toEqual([pairId]);
    expect(flipHabitatConcentration(matched, a)).toBe(matched);
    expect(flipHabitatConcentration(matched, b)).toBe(matched);
  });

  it("holds a mismatch face up until settle, then turns it back", () => {
    const state = dealt();
    const first = 0;
    const other = state.cards.findIndex((card) => card.pairId !== state.cards[0]!.pairId);
    const comparing = flipHabitatConcentration(flipHabitatConcentration(state, first), other);
    expect(comparing.phase).toBe("comparing");
    expect(comparing.faceUp).toEqual([first, other]);
    const third = state.cards.findIndex((_, index) => index !== first && index !== other);
    expect(flipHabitatConcentration(comparing, third)).toBe(comparing); // extra flip ignored
    const settled = settleHabitatConcentration(comparing);
    expect(settled).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(settleHabitatConcentration(settled)).toBe(settled); // settling twice is a no-op
    expect(flipHabitatConcentration(settled, first).faceUp).toEqual([first]);
  });

  it("matches a creature with its own home only, keeps it matched and wins on the last pair", () => {
    let state = dealt(3, 3, 5);
    const pairIds = [...new Set(state.cards.map((card) => card.pairId))];
    // A creature card never matches a different pair's home card.
    const [creatureIndex] = indicesOf(state, pairIds[0]!);
    const wrongHome = state.cards.findIndex(
      (card) => card.side === "habitat" && card.pairId !== pairIds[0],
    );
    const mismatch = flipHabitatConcentration(
      flipHabitatConcentration(state, creatureIndex!), wrongHome,
    );
    expect(mismatch.phase).toBe("comparing");
    expect(mismatch.matched).toEqual([]);
    state = settleHabitatConcentration(mismatch);
    for (const pairId of pairIds) {
      const [a, b] = indicesOf(state, pairId) as [number, number];
      const creatureCard = state.cards[a]!;
      const homeCard = state.cards[b]!;
      expect([creatureCard.side, homeCard.side].sort()).toEqual(["creature", "habitat"]);
      state = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
      expect(isHabitatCardFaceUp(state, a)).toBe(true);
      expect(isHabitatCardFaceUp(state, b)).toBe(true);
    }
    expect(state.phase).toBe("won");
    expect(state.matched).toHaveLength(3);
    expect(flipHabitatConcentration(state, 0)).toBe(state);
  });

  it("returns an explanation only once the pair is matched", () => {
    let state = dealt();
    const pairId = state.cards[0]!.pairId;
    expect(habitatMatchExplanation(state, pairId)).toBeNull(); // dealt but not matched
    expect(habitatMatchExplanation(state, "creature.never-dealt")).toBeNull();
    const [a, b] = indicesOf(state, pairId) as [number, number];
    const oneUp = flipHabitatConcentration(state, a);
    expect(habitatMatchExplanation(oneUp, pairId)).toBeNull(); // still only one card up
    const matched = flipHabitatConcentration(oneUp, b);
    expect(habitatMatchExplanation(matched, pairId)).toBe(state.explanations[pairId]!);
    expect(habitatMatchExplanation(matched, pairId)!.trim().length).toBeGreaterThan(0);
  });

  it("never mutates the state or relationships it was given", () => {
    const pool = relationships(8);
    const poolBefore = JSON.stringify(pool);
    const state = dealt();
    const before = JSON.stringify(state);
    flipHabitatConcentration(flipHabitatConcentration(state, 0), 1);
    settleHabitatConcentration(state);
    dealHabitatConcentration(pool, { random: seeded(1) });
    unambiguousHabitatPairs(pool);
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(pool)).toBe(poolBefore);
  });
});

describe("switching modes after a partial round (#813)", () => {
  it("a fresh deal carries no face-up or matched state from the round before", () => {
    const pool = relationships(8);
    let state = dealt(8, 3, 11);
    const pairId = state.cards[0]!.pairId;
    const [a, b] = indicesOf(state, pairId) as [number, number];
    state = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    expect(state.matched).toEqual([pairId]); // a partial round: one pair matched
    const classicStyle = flipHabitatConcentration(state, state.cards.findIndex(
      (card) => card.pairId !== pairId,
    ));
    expect(classicStyle.faceUp).toHaveLength(1); // and a card left face up

    // Switching modes means dealing again from the same relationships.
    const fresh = dealHabitatConcentration(pool, { random: seeded(23) });
    if (!fresh.ok) throw new Error("expected a deal");
    expect(fresh.state.faceUp).toEqual([]);
    expect(fresh.state.matched).toEqual([]);
    expect(fresh.state.phase).toBe("playing");
    expect(habitatMatchExplanation(fresh.state, pairId)).toBeNull();
    // And the classic mode stays available when habitat pairs run out.
    const locked = pool.map((rel) => ({ ...rel, habitatDiscovered: false }));
    expect(habitatModeAvailable(locked)).toBe(false);
    expect(dealHabitatConcentration(locked)).toMatchObject({ ok: false, reason: "too-few-pairs" });
  });
});
