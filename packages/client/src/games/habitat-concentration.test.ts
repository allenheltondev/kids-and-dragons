/**
 * Habitat Concentration (#813, epic #801): valid and ambiguous boards, locked
 * homes, rapid taps, mismatch recovery, explanations that appear only on a
 * match, switching modes after a partial round, and the references validated
 * against the existing field guide content.
 */

import { describe, expect, it } from "vitest";
import type { FieldGuide } from "@kad/shared";
import real from "../../../../content/field-guide.json";
import type { CampGameEntry } from "./camp-game-catalog";
import { dealConcentration } from "./concentration";
import {
  HABITAT_CONCENTRATION_RULE,
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  habitatModeAvailable,
  habitatPairId,
  isHabitatFaceUp,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatConcentrationState,
  type HabitatRelationship,
  type HabitatSide,
} from "./habitat-concentration";

/** Deterministic rng: a seeded LCG, so shuffles are reproducible. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

interface RelationshipOverrides {
  creature?: Partial<HabitatSide>;
  habitat?: Partial<HabitatSide>;
  explanation?: string;
  creatureDiscovered?: boolean;
  habitatDiscovered?: boolean;
}

let counter = 0;
/** A synthetic relationship; every call gets its own ids and pictures. */
function relationship(overrides: RelationshipOverrides = {}): HabitatRelationship {
  const n = counter++;
  return {
    creature: {
      id: `creature.test_${n}`,
      name: `Testcreature ${n}`,
      art: `/art/creature-${n}.png`,
      ...overrides.creature,
    },
    habitat: {
      id: `biome.test_${n}`,
      name: `Testhome ${n}`,
      art: `/art/home-${n}.png`,
      ...overrides.habitat,
    },
    explanation: overrides.explanation ?? `Testcreature ${n} makes its home in Testhome ${n}.`,
    ...(overrides.creatureDiscovered === undefined ? {} : { creatureDiscovered: overrides.creatureDiscovered }),
    ...(overrides.habitatDiscovered === undefined ? {} : { habitatDiscovered: overrides.habitatDiscovered }),
  };
}

function relationships(count: number): HabitatRelationship[] {
  return Array.from({ length: count }, () => relationship());
}

function dealt(rels: readonly HabitatRelationship[], pairs?: number, seed = 7): HabitatConcentrationState {
  const deal = dealHabitatConcentration(rels, { ...(pairs === undefined ? {} : { pairs }), random: seeded(seed) });
  if (!deal.ok) throw new Error(`expected a deal, got ${deal.reason}`);
  return deal.state;
}

const pairIndices = (state: HabitatConcentrationState, pairId: string): number[] =>
  state.cards.flatMap((card, index) => (card.pairId === pairId ? [index] : []));

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value as Record<string, unknown>)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

describe("dealing (#813)", () => {
  it("deals a default board of three pairs, one creature card and one home card each", () => {
    const rels = relationships(6);
    const state = dealt(rels);
    expect(state.cards).toHaveLength(6);
    const pairIds = new Set(state.cards.map((card) => card.pairId));
    expect(pairIds.size).toBe(3);
    for (const pairId of pairIds) {
      const sides = state.cards
        .filter((card) => card.pairId === pairId)
        .map((card) => card.side)
        .sort();
      expect(sides).toEqual(["creature", "habitat"]);
    }
    expect(new Set(state.cards.map((card) => card.key)).size).toBe(6);
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });

  it("states the rule before play, naming no specific creature or home", () => {
    const rels = relationships(4);
    const state = dealt(rels);
    expect(state.rule).toBe(HABITAT_CONCENTRATION_RULE);
    expect(state.rule.toLowerCase()).toContain("creature");
    expect(state.rule.toLowerCase()).toContain("home");
    for (const rel of rels) {
      expect(state.rule).not.toContain(rel.creature.name);
      expect(state.rule).not.toContain(rel.habitat.name);
    }
  });

  it("deals two pairs by default when only two unambiguous pairs exist", () => {
    expect(dealt(relationships(2)).cards).toHaveLength(4);
  });

  it("refuses when fewer than two unambiguous pairs exist, counting only dealable ones", () => {
    expect(dealHabitatConcentration(relationships(1), { random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 1,
    });
    expect(dealHabitatConcentration([], { random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 0,
    });
    // Two creatures sharing one displayed home are ambiguous, so they count as none.
    const home = { id: "biome.shared", name: "Shared Home", art: "/art/shared.png" };
    const ambiguous = [relationship({ habitat: home }), relationship({ habitat: home })];
    expect(dealHabitatConcentration(ambiguous, { random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 0,
    });
  });

  it("deals exactly the explicit board size, never padding or silently capping", () => {
    const rels = relationships(5);
    expect(dealt(rels, 2).cards).toHaveLength(4);
    expect(dealt(rels, 4).cards).toHaveLength(8);
    expect(dealHabitatConcentration(rels, { pairs: 6, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 6,
      have: 5,
    });
    expect(dealHabitatConcentration(relationships(1), { pairs: 2, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 1,
    });
    // A board smaller than two pairs is refused too.
    expect(dealHabitatConcentration(rels, { pairs: 1, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 5,
    });
  });

  it("never mutates the relationships or state it is given", () => {
    const rels = relationships(5);
    const before = JSON.stringify(rels);
    const frozen = deepFreeze(rels);
    const deal = dealHabitatConcentration(frozen, { pairs: 3, random: seeded(2) });
    if (!deal.ok) throw new Error("expected a deal");
    const stateBefore = JSON.stringify(deal.state);
    const flipped = flipHabitatConcentration(flipHabitatConcentration(deal.state, 0), 1);
    settleHabitatConcentration(flipped);
    unambiguousHabitatPairs(frozen);
    habitatModeAvailable(frozen);
    expect(JSON.stringify(rels)).toBe(before);
    expect(JSON.stringify(deal.state)).toBe(stateBefore);
  });
});

describe("unambiguous pairs (#813)", () => {
  it("deals only authored relationships with a picture on both sides", () => {
    const blank = relationship({ explanation: "   " });
    const empty = relationship({ explanation: "" });
    const noCreatureArt = relationship({ creature: { art: null } });
    const noHabitatArt = relationship({ habitat: { art: "" } });
    const good = relationship();
    expect(unambiguousHabitatPairs([blank, empty, noCreatureArt, noHabitatArt, good])).toEqual([good]);
  });

  it("keeps locked creatures and locked homes out", () => {
    const lockedCreature = relationship({ creatureDiscovered: false });
    const lockedHome = relationship({ habitatDiscovered: false });
    const discovered = relationship({ creatureDiscovered: true, habitatDiscovered: true });
    const unspecified = relationship();
    expect(unambiguousHabitatPairs([lockedCreature, lockedHome, discovered, unspecified])).toEqual([
      discovered,
      unspecified,
    ]);
  });

  it("excludes both relationships when two creatures share one displayed home", () => {
    const home = { id: "biome.shared", name: "Shared Home", art: "/art/shared.png" };
    const a = relationship({ habitat: home });
    const b = relationship({ habitat: home });
    const c = relationship();
    expect(unambiguousHabitatPairs([a, b, c])).toEqual([c]);
  });

  it("excludes both relationships when one creature claims two homes", () => {
    const creature = { id: "creature.twofold", name: "Twofold", art: "/art/twofold.png" };
    const a = relationship({ creature });
    const b = relationship({ creature });
    const c = relationship();
    expect(unambiguousHabitatPairs([a, b, c])).toEqual([c]);
  });

  it("excludes cards whose picture collides with another card's picture", () => {
    const a = relationship();
    // b's home shows the same picture as a's creature: two cards would look alike.
    const b = relationship({ habitat: { art: a.creature.art } });
    const c = relationship();
    expect(unambiguousHabitatPairs([a, b, c])).toEqual([c]);
    // A creature whose own home shows its picture is excluded as well.
    const self = relationship();
    const selfCollision = { ...self, habitat: { ...self.habitat, art: self.creature.art } };
    expect(unambiguousHabitatPairs([selfCollision])).toEqual([]);
  });

  it("judges picture collisions only among the relationships that would deal", () => {
    const good = relationship();
    // A locked home never reaches a board, so its picture cannot collide there.
    const locked = relationship({ creature: { art: good.creature.art }, habitatDiscovered: false });
    expect(unambiguousHabitatPairs([good, locked])).toEqual([good]);
  });

  it("reports the mode unavailable below two unambiguous pairs; classic mode still deals", () => {
    expect(habitatModeAvailable(relationships(2))).toBe(true);
    expect(habitatModeAvailable(relationships(5))).toBe(true);
    expect(habitatModeAvailable(relationships(1))).toBe(false);
    expect(habitatModeAvailable([])).toBe(false);
    const home = { id: "biome.shared", name: "Shared Home", art: "/art/shared.png" };
    expect(habitatModeAvailable([relationship({ habitat: home }), relationship({ habitat: home })])).toBe(false);
    // The classic mode (#812) is untouched and still deals from the same discoveries.
    const classicPicture = (n: number): CampGameEntry => ({
      id: `creature.classic_${n}`,
      kind: "creature",
      name: `Classic ${n}`,
      art: `/art/classic-${n}.png`,
      source: "household",
    });
    const classic = dealConcentration([0, 1, 2].map(classicPicture), 3, seeded(4));
    expect(classic.ok).toBe(true);
  });
});

describe("flipping (#813)", () => {
  it("ignores double taps, matched cards, out-of-range taps and taps after the win", () => {
    const state = dealt(relationships(4));
    expect(flipHabitatConcentration(state, 999)).toBe(state);
    const oneUp = flipHabitatConcentration(state, 0);
    expect(oneUp.faceUp).toEqual([0]);
    expect(flipHabitatConcentration(oneUp, 0)).toBe(oneUp); // double tap: same state
    const pairId = state.cards[0]!.pairId;
    const [a, b] = pairIndices(state, pairId) as [number, number];
    const matched = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    expect(flipHabitatConcentration(matched, a)).toBe(matched);
    expect(flipHabitatConcentration(matched, b)).toBe(matched);
  });

  it("holds a mismatch up for comparing, ignores extra flips, then turns it back", () => {
    const state = dealt(relationships(4));
    const first = 0;
    const other = state.cards.findIndex(
      (card, index) => index !== first && card.pairId !== state.cards[first]!.pairId,
    );
    const comparing = flipHabitatConcentration(flipHabitatConcentration(state, first), other);
    expect(comparing.phase).toBe("comparing");
    expect(comparing.faceUp).toEqual([first, other]);
    expect(comparing.matched).toEqual([]);
    const third = state.cards.findIndex((_, index) => index !== first && index !== other);
    expect(flipHabitatConcentration(comparing, third)).toBe(comparing); // extra flip ignored
    expect(flipHabitatConcentration(comparing, first)).toBe(comparing);
    const settled = settleHabitatConcentration(comparing);
    expect(settled).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(settleHabitatConcentration(settled)).toBe(settled); // settling twice is a no-op
    // And the same cards can be tried again after recovery.
    expect(flipHabitatConcentration(settled, first).faceUp).toEqual([first]);
  });

  it("matches a creature with its own home in either order, and keeps the pair visible", () => {
    const state = dealt(relationships(4));
    const pairId = state.cards[0]!.pairId;
    const creatureIndex = state.cards.findIndex((card) => card.pairId === pairId && card.side === "creature");
    const habitatIndex = state.cards.findIndex((card) => card.pairId === pairId && card.side === "habitat");
    // Home first, then its creature.
    const oneUp = flipHabitatConcentration(state, habitatIndex);
    expect(oneUp.faceUp).toEqual([habitatIndex]);
    const matched = flipHabitatConcentration(oneUp, creatureIndex);
    expect(matched.matched).toEqual([pairId]);
    expect(matched.faceUp).toEqual([]);
    expect(matched.phase).toBe("playing");
    expect(isHabitatFaceUp(matched, creatureIndex)).toBe(true);
    expect(isHabitatFaceUp(matched, habitatIndex)).toBe(true);
    expect(isHabitatFaceUp(state, creatureIndex)).toBe(false);
  });

  it("never matches two cards that are not a pair", () => {
    const state = dealt(relationships(4));
    const creatureCards = state.cards
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => card.side === "creature");
    // Two creature cards.
    const twoCreatures = flipHabitatConcentration(
      flipHabitatConcentration(state, creatureCards[0]!.index),
      creatureCards[1]!.index,
    );
    expect(twoCreatures.phase).toBe("comparing");
    expect(twoCreatures.matched).toEqual([]);
    // A creature and another pair's home.
    const pairId = state.cards[0]!.pairId;
    const creatureIndex = state.cards.findIndex((card) => card.pairId === pairId && card.side === "creature");
    const otherHome = state.cards.findIndex((card) => card.pairId !== pairId && card.side === "habitat");
    const crossed = flipHabitatConcentration(flipHabitatConcentration(state, creatureIndex), otherHome);
    expect(crossed.phase).toBe("comparing");
    expect(crossed.matched).toEqual([]);
  });

  it("wins on the final pair and ignores further taps", () => {
    let state = dealt(relationships(3), 2, 5);
    for (const pairId of new Set(state.cards.map((card) => card.pairId))) {
      const [a, b] = pairIndices(state, pairId) as [number, number];
      state = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    }
    expect(state.phase).toBe("won");
    expect(state.matched).toHaveLength(2);
    expect(flipHabitatConcentration(state, 0)).toBe(state);
  });

  it("shows a match's explanation only once the pair is matched", () => {
    const state = dealt(relationships(4));
    const pairId = state.cards[0]!.pairId;
    const [a, b] = pairIndices(state, pairId) as [number, number];
    expect(habitatMatchExplanation(state, pairId)).toBeNull(); // fresh board
    const oneUp = flipHabitatConcentration(state, a);
    expect(habitatMatchExplanation(oneUp, pairId)).toBeNull(); // face up, not yet matched
    expect(habitatMatchExplanation(state, "creature.nope~biome.nope")).toBeNull(); // never dealt
    const matched = flipHabitatConcentration(oneUp, b);
    const expected = state.explanations[pairId];
    expect(expected).toBeTruthy();
    expect(habitatMatchExplanation(matched, pairId)).toBe(expected);
    // A different pair on the same board is still unmatched.
    const otherPair = state.cards.find((card) => card.pairId !== pairId)!.pairId;
    expect(habitatMatchExplanation(matched, otherPair)).toBeNull();
  });
});

describe("switching modes after a partial round (#813)", () => {
  it("deals fresh, with no face-up or matched state carried over", () => {
    const rels = relationships(5);
    let state = dealt(rels, 3, 11);
    // A partial round: one pair matched, one card left face up.
    const pairId = state.cards[0]!.pairId;
    const [a, b] = pairIndices(state, pairId) as [number, number];
    state = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    const leftover = state.cards.findIndex((card) => card.pairId !== pairId);
    state = flipHabitatConcentration(state, leftover);
    expect(state.faceUp).toHaveLength(1);
    expect(state.matched).toHaveLength(1);
    const before = JSON.stringify(state);
    // Switching modes deals again from the same relationships.
    const fresh = dealt(rels, 3, 11);
    expect(fresh).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    for (const card of fresh.cards) {
      expect(habitatMatchExplanation(fresh, card.pairId)).toBeNull();
    }
    // The abandoned round is untouched.
    expect(JSON.stringify(state)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// References validated against the existing content.
// ---------------------------------------------------------------------------

const guide = real as unknown as FieldGuide;

/**
 * Real creature-to-home references, mirroring the authored `primary_locations`
 * in canon/creatures.yaml (canon is the source of truth; the field guide
 * projects names and pictures but not the locations themselves). Every id is
 * validated against content/field-guide.json below, so a content change that
 * renames, recategorises or repaints an entry fails here loudly.
 */
const REAL_HOMES: readonly (readonly [string, string])[] = [
  ["creature.embermoth", "biome.red_sky_foothills"],
  ["creature.embermoth", "location.mount_red_sky"],
  ["creature.mosshorn", "biome.enchanted_woods"],
  ["creature.mosshorn", "location.mosshome"],
  ["creature.jackalope", "biome.plains"],
  ["creature.jackalope", "biome.sunward_fields"],
  ["creature.jackalope", "biome.eastern_plains"],
  ["creature.cloud_whale", "biome.sky_islands"],
  ["creature.snowhorn_goat", "biome.frostfang_peaks"],
  ["creature.snowhorn_goat", "biome.glacier_of_origins"],
  ["creature.silver_otter", "location.stone_crossing"],
  ["creature.silver_otter", "biome.mermaid_cove"],
  ["creature.reefglider", "biome.mermaid_cove"],
  ["creature.glassback_crab", "biome.red_sky_foothills"],
  ["creature.glassback_crab", "location.mount_red_sky"],
  ["creature.cinder_wolf", "biome.red_sky_foothills"],
  ["creature.cinder_wolf", "biome.plains"],
  ["creature.mire_mimic", "biome.whispering_marsh"],
  ["creature.frost_wyrm", "biome.frostfang_peaks"],
  ["creature.frost_wyrm", "biome.glacier_of_origins"],
  ["creature.river_drake", "location.stone_crossing"],
  ["creature.bone_crawler", "location.bone_yard"],
  ["creature.echo_hunter", "location.skullwater_cave"],
  ["creature.will_o_wisp", "biome.whispering_marsh"],
  ["creature.will_o_wisp", "biome.enchanted_woods"],
  ["creature.restless_remains", "location.bone_yard"],
  ["creature.loftmire", "biome.whispering_marsh"],
  ["creature.legend_dragon", "location.mount_red_sky"],
  ["creature.kavari", "location.skullwater_cave"],
];

function guideSide(id: string, category: string): HabitatSide {
  const entry = guide.entries[id];
  if (!entry) throw new Error(`no field guide entry for ${id}`);
  if (entry.category !== category) throw new Error(`${id} is a ${entry.category} entry, not ${category}`);
  if (!entry.art) throw new Error(`${id} has no picture in the field guide`);
  return { id, name: entry.title, art: entry.art };
}

function realRelationship(
  creatureId: string,
  habitatId: string,
  extra: Partial<HabitatRelationship> = {},
): HabitatRelationship {
  const creature = guideSide(creatureId, "creatures");
  const habitat = guideSide(habitatId, "places");
  return {
    creature,
    habitat,
    explanation: `${creature.name} makes its home in ${habitat.name}.`,
    ...extra,
  };
}

describe("content references (#813)", () => {
  it("validates every reference against the existing field guide", () => {
    for (const [creatureId, habitatId] of REAL_HOMES) {
      const creature = guide.entries[creatureId];
      expect(creature, `creature reference ${creatureId}`).toBeDefined();
      expect(creature?.category, `category of ${creatureId}`).toBe("creatures");
      expect(creature?.art, `picture of ${creatureId}`).toBeTruthy();
      const habitat = guide.entries[habitatId];
      expect(habitat, `habitat reference ${habitatId}`).toBeDefined();
      expect(habitat?.category, `category of ${habitatId}`).toBe("places");
      expect(habitat?.art, `picture of ${habitatId}`).toBeTruthy();
    }
  });

  it("deals a valid board from real content, with the guide's own names and pictures", () => {
    const rels = [
      realRelationship("creature.cloud_whale", "biome.sky_islands"),
      realRelationship("creature.bone_crawler", "location.bone_yard"),
      realRelationship("creature.echo_hunter", "location.skullwater_cave"),
      realRelationship("creature.mire_mimic", "biome.whispering_marsh"),
    ];
    expect(unambiguousHabitatPairs(rels)).toHaveLength(4);
    expect(habitatModeAvailable(rels)).toBe(true);
    const state = dealt(rels);
    expect(state.cards).toHaveLength(6);
    for (const card of state.cards) {
      const entry = guide.entries[card.picture.id];
      expect(card.picture.name).toBe(entry?.title);
      expect(card.picture.art).toBe(entry?.art);
    }
    // Match a pair and read its explanation.
    const pairId = state.cards[0]!.pairId;
    const rel = rels.find((r) => habitatPairId(r) === pairId)!;
    const [a, b] = pairIndices(state, pairId) as [number, number];
    expect(habitatMatchExplanation(state, pairId)).toBeNull();
    const matched = flipHabitatConcentration(flipHabitatConcentration(state, a), b);
    expect(habitatMatchExplanation(matched, pairId)).toBe(rel.explanation);
  });

  it("excludes ambiguous real sets: shared homes and a creature with two homes", () => {
    const rels = [
      realRelationship("creature.cinder_wolf", "biome.red_sky_foothills"),
      realRelationship("creature.glassback_crab", "biome.red_sky_foothills"),
      realRelationship("creature.embermoth", "biome.red_sky_foothills"),
      realRelationship("creature.embermoth", "location.mount_red_sky"),
      realRelationship("creature.cloud_whale", "biome.sky_islands"),
    ];
    // The foothills are claimed by three creatures and the embermoth by two
    // homes, so only the cloud whale's pair has one defensible partner per card.
    expect(unambiguousHabitatPairs(rels).map((r) => habitatPairId(r))).toEqual([
      habitatPairId(rels[4]!),
    ]);
    expect(habitatModeAvailable(rels)).toBe(false);
  });

  it("keeps locked real homes and creatures out of boards", () => {
    const visited = realRelationship("creature.cloud_whale", "biome.sky_islands");
    const lockedHome = realRelationship("creature.cloud_whale", "biome.sky_islands", {
      habitatDiscovered: false,
    });
    const lockedCreature = realRelationship("creature.bone_crawler", "location.bone_yard", {
      creatureDiscovered: false,
    });
    // A locked duplicate never deals, so it cannot make the discovered pair ambiguous.
    expect(unambiguousHabitatPairs([visited, lockedHome])).toEqual([visited]);
    expect(
      unambiguousHabitatPairs([lockedCreature, realRelationship("creature.echo_hunter", "location.skullwater_cave")]),
    ).toHaveLength(1);
    expect(habitatModeAvailable([lockedHome, lockedCreature])).toBe(false);
  });

  it("holds the board invariants over the whole real relationship set", () => {
    const rels = REAL_HOMES.map(([creatureId, habitatId]) => realRelationship(creatureId, habitatId));
    const pairs = unambiguousHabitatPairs(rels);
    const creatureIds = pairs.map((r) => r.creature.id);
    const habitatIds = pairs.map((r) => r.habitat.id);
    const arts = pairs.flatMap((r) => [r.creature.art, r.habitat.art]);
    // One defensible partner per card: no shared creature, home or picture.
    expect(new Set(creatureIds).size).toBe(creatureIds.length);
    expect(new Set(habitatIds).size).toBe(habitatIds.length);
    expect(new Set(arts).size).toBe(arts.length);
    // Anything the real content claims twice stays out, whatever canon authors next.
    const claims = (ids: readonly string[]): Map<string, number> => {
      const counts = new Map<string, number>();
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
      return counts;
    };
    const creatureClaims = claims(REAL_HOMES.map(([creatureId]) => creatureId));
    const habitatClaims = claims(REAL_HOMES.map(([, habitatId]) => habitatId));
    for (const r of pairs) {
      expect(creatureClaims.get(r.creature.id)).toBe(1);
      expect(habitatClaims.get(r.habitat.id)).toBe(1);
      expect(guide.entries[r.creature.id]?.art).toBe(r.creature.art);
      expect(guide.entries[r.habitat.id]?.art).toBe(r.habitat.art);
    }
    expect(habitatModeAvailable(rels)).toBe(pairs.length >= 2);
  });
});
