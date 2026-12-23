/**
 * Habitat Concentration (#813): unambiguous boards only (two creatures
 * sharing one displayed home excludes both), locked homes, refusals that
 * never pad or cap, rapid taps, mismatch recovery, explanations shown only
 * once matched, fresh deals when switching modes after a partial round, and
 * every content reference checked against content/field-guide.json.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FieldGuide } from "@kad/shared";
import {
  HABITAT_CONCENTRATION_RULE,
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatCardLabel,
  habitatMatchExplanation,
  habitatModeAvailable,
  habitatPairId,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatCard,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";

const rel = (
  creatureId: string,
  creatureName: string,
  creatureArt: string | null,
  habitatId: string,
  habitatName: string,
  habitatArt: string | null,
  explanation: string,
  flags: { creatureDiscovered?: boolean; habitatDiscovered?: boolean } = {},
): HabitatRelationship => ({
  creature: { id: creatureId, name: creatureName, art: creatureArt },
  habitat: { id: habitatId, name: habitatName, art: habitatArt },
  explanation,
  ...flags,
});

/**
 * Authored creature-to-home pairs backed by canon `primary_locations`
 * (canon/creatures.yaml), with the names and pictures of
 * content/field-guide.json. Each creature and each home appears once, so
 * every one of these deals.
 */
const CONTENT_PAIRS: HabitatRelationship[] = [
  rel(
    "creature.mosshorn",
    "Mosshorn",
    "/assets/entities/mosshorn/portrait.webp",
    "biome.enchanted_woods",
    "Enchanted Woods",
    "/assets/biomes/enchanted_woods/portrait.webp",
    "Mosshorns graze where the forest is healthy, and the Enchanted Woods is their home.",
  ),
  rel(
    "creature.cloud_whale",
    "Cloud Whale",
    "/assets/entities/cloud_whale/portrait.webp",
    "biome.sky_islands",
    "Sky Islands",
    "/assets/biomes/sky_islands/portrait.webp",
    "Cloud whales drift between the Sky Islands, their whole lives above the ground.",
  ),
  rel(
    "creature.mire_mimic",
    "Mire Mimic",
    "/assets/entities/mire_mimic/portrait.webp",
    "biome.whispering_marsh",
    "Whispering Marsh",
    "/assets/biomes/whispering_marsh/portrait.webp",
    "A mire mimic waits in the Whispering Marsh, dressed as whatever you step past.",
  ),
  rel(
    "creature.reefglider",
    "Reefglider",
    "/assets/entities/reefglider/portrait.webp",
    "biome.mermaid_cove",
    "Mermaid Cove",
    "/assets/biomes/mermaid_cove/portrait.webp",
    "Reefgliders ride the warm shallows of Mermaid Cove.",
  ),
  rel(
    "creature.jackalope",
    "Jackalope",
    "/assets/entities/jackalope/portrait.webp",
    "biome.plains",
    "The Plains",
    "/assets/biomes/plains/portrait.webp",
    "Jackalopes race along the roads of the Plains.",
  ),
];

/** Canon also claims the Enchanted Woods for the will-o'-wisp: one home, two creatures. */
const WILL_O_WISP_IN_WOODS = rel(
  "creature.will_o_wisp",
  "Will-o'-Wisp",
  "/assets/entities/will_o_wisp/portrait.webp",
  "biome.enchanted_woods",
  "Enchanted Woods",
  "/assets/biomes/enchanted_woods/portrait.webp",
  "Will-o'-wisps drift through the Enchanted Woods at night.",
);

/** Canon claims two homes for the jackalope: one creature, two homes. */
const JACKALOPE_IN_SUNWARD_FIELDS = rel(
  "creature.jackalope",
  "Jackalope",
  "/assets/entities/jackalope/portrait.webp",
  "biome.sunward_fields",
  "The Sunward Fields",
  "/assets/biomes/sunward_fields/portrait.webp",
  "Jackalopes race along the roads of the Sunward Fields.",
);

/** Every real content reference used in this file, for the guide check below. */
const CONTENT_REFERENCES: HabitatRelationship[] = [...CONTENT_PAIRS, WILL_O_WISP_IN_WOODS, JACKALOPE_IN_SUNWARD_FIELDS];

/** Deterministic rng: a seeded LCG, so shuffles are reproducible. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(
  relationships: HabitatRelationship[],
  options: { pairs?: number; seed?: number } = {},
): HabitatConcentrationState {
  const deal = dealHabitatConcentration(relationships, {
    pairs: options.pairs,
    random: seeded(options.seed ?? 7),
  });
  if (!deal.ok) throw new Error(`expected a deal: ${JSON.stringify(deal)}`);
  return deal.state;
}

const pairIndices = (state: HabitatConcentrationState, pairId: string): { creature: number; habitat: number } => ({
  creature: state.cards.findIndex((card) => card.pairId === pairId && card.side === "creature"),
  habitat: state.cards.findIndex((card) => card.pairId === pairId && card.side === "habitat"),
});

describe("unambiguous pairs (#813)", () => {
  it("keeps authored, discovered, unambiguous relationships in input order", () => {
    expect(unambiguousHabitatPairs(CONTENT_PAIRS)).toEqual(CONTENT_PAIRS);
  });

  it("excludes rows that were never authored: a blank explanation or a missing picture", () => {
    const unauthored = [
      rel("creature.a", "A", "/art/a.webp", "biome.x", "X", "/art/x.webp", "   "),
      rel("creature.b", "B", null, "biome.y", "Y", "/art/y.webp", "B lives in Y."),
      rel("creature.c", "C", "/art/c.webp", "biome.z", "Z", null, "C lives in Z."),
      rel("creature.d", "D", "", "biome.w", "W", "/art/w.webp", "D lives in W."),
    ];
    expect(unambiguousHabitatPairs(unauthored)).toEqual([]);
  });

  it("excludes locked homes and locked creatures; explicit or absent flags deal", () => {
    const locked = [
      { ...CONTENT_PAIRS[0]!, habitatDiscovered: false },
      { ...CONTENT_PAIRS[1]!, creatureDiscovered: false },
      { ...CONTENT_PAIRS[2]!, creatureDiscovered: true, habitatDiscovered: true },
      CONTENT_PAIRS[3]!,
    ];
    expect(unambiguousHabitatPairs(locked).map((r) => r.creature.id)).toEqual([
      "creature.mire_mimic",
      "creature.reefglider",
    ]);
  });

  it("excludes both creatures sharing one displayed home, and keeps an unambiguous neighbor", () => {
    const shared = [CONTENT_PAIRS[0]!, WILL_O_WISP_IN_WOODS, CONTENT_PAIRS[1]!];
    expect(unambiguousHabitatPairs(shared).map((r) => r.creature.id)).toEqual(["creature.cloud_whale"]);
  });

  it("excludes both relationships claiming one creature for two homes", () => {
    const claimed = [CONTENT_PAIRS[4]!, JACKALOPE_IN_SUNWARD_FIELDS, CONTENT_PAIRS[1]!];
    expect(unambiguousHabitatPairs(claimed).map((r) => r.creature.id)).toEqual(["creature.cloud_whale"]);
  });

  it("excludes any card whose picture collides with another card's picture", () => {
    // Two different homes that would show the same picture.
    const sameHomeArt = [
      rel("creature.a", "A", "/art/a.webp", "biome.x", "X", "/art/shared.webp", "A lives in X."),
      rel("creature.b", "B", "/art/b.webp", "biome.y", "Y", "/art/shared.webp", "B lives in Y."),
    ];
    expect(unambiguousHabitatPairs(sameHomeArt)).toEqual([]);
    // A creature's picture colliding with another pair's home picture.
    const crossCollision = [
      rel("creature.a", "A", "/art/shared.webp", "biome.x", "X", "/art/x.webp", "A lives in X."),
      rel("creature.b", "B", "/art/b.webp", "biome.y", "Y", "/art/shared.webp", "B lives in Y."),
    ];
    expect(unambiguousHabitatPairs(crossCollision)).toEqual([]);
    // A pair whose own two cards would show the same picture.
    const selfCollision = [
      rel("creature.a", "A", "/art/same.webp", "biome.x", "X", "/art/same.webp", "A lives in X."),
    ];
    expect(unambiguousHabitatPairs(selfCollision)).toEqual([]);
    // A collision excludes both of its pairs, not the unambiguous neighbor.
    const withSurvivor = [
      ...sameHomeArt,
      rel("creature.c", "C", "/art/c.webp", "biome.z", "Z", "/art/z.webp", "C lives in Z."),
    ];
    expect(unambiguousHabitatPairs(withSurvivor).map((r) => r.creature.id)).toEqual(["creature.c"]);
  });

  it("offers the mode only with at least two unambiguous pairs, so classic mode stays available", () => {
    expect(habitatModeAvailable([])).toBe(false);
    expect(habitatModeAvailable([CONTENT_PAIRS[0]!])).toBe(false);
    expect(habitatModeAvailable([CONTENT_PAIRS[0]!, WILL_O_WISP_IN_WOODS])).toBe(false);
    expect(habitatModeAvailable(CONTENT_PAIRS.slice(0, 2))).toBe(true);
    expect(habitatModeAvailable(CONTENT_PAIRS)).toBe(true);
  });
});

describe("dealing (#813)", () => {
  it("deals two different pictures per pair, a creature and its home, three pairs by default", () => {
    const state = dealt(CONTENT_PAIRS);
    expect(state.cards).toHaveLength(6);
    const byPair = new Map<string, HabitatCard[]>();
    for (const card of state.cards) byPair.set(card.pairId, [...(byPair.get(card.pairId) ?? []), card]);
    expect(byPair.size).toBe(3);
    for (const cards of byPair.values()) {
      expect(cards).toHaveLength(2);
      expect(new Set(cards.map((card) => card.side))).toEqual(new Set(["creature", "habitat"]));
      expect(cards[0]!.picture.id).not.toBe(cards[1]!.picture.id);
      expect(cards[0]!.key).not.toBe(cards[1]!.key);
    }
    expect(new Set(state.cards.map((card) => card.key)).size).toBe(6);
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(state.rule).toBe(HABITAT_CONCENTRATION_RULE);
  });

  it("defaults to two pairs when only two are available", () => {
    expect(dealt(CONTENT_PAIRS.slice(0, 2)).cards).toHaveLength(4);
  });

  it("refuses too few pairs with needed and have, never padding or silently capping", () => {
    expect(dealHabitatConcentration(CONTENT_PAIRS.slice(0, 1))).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 1,
    });
    expect(dealHabitatConcentration([])).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 0 });
    // Ambiguous and locked rows do not count toward a board.
    expect(dealHabitatConcentration([CONTENT_PAIRS[0]!, WILL_O_WISP_IN_WOODS])).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 0,
    });
    // An explicit board larger than what is available is refused, not capped.
    expect(dealHabitatConcentration(CONTENT_PAIRS.slice(0, 3), { pairs: 4 })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 4,
      have: 3,
    });
    expect(dealHabitatConcentration(CONTENT_PAIRS, { pairs: 1 })).toEqual({
      ok: false,
      reason: "too-few-pairs",
      needed: 2,
      have: 5,
    });
    // An explicit board that fits deals exactly that many pairs.
    const two = dealHabitatConcentration(CONTENT_PAIRS, { pairs: 2, random: seeded(1) });
    if (!two.ok) throw new Error("expected a deal");
    expect(two.state.cards).toHaveLength(4);
    const five = dealHabitatConcentration(CONTENT_PAIRS, { pairs: 5, random: seeded(1) });
    if (!five.ok) throw new Error("expected a deal");
    expect(five.state.cards).toHaveLength(10);
  });

  it("states the rule before play without naming a specific creature or home", () => {
    const state = dealt(CONTENT_PAIRS);
    expect(state.rule).toMatch(/creature/i);
    expect(state.rule).toMatch(/home/i);
    for (const relationship of CONTENT_REFERENCES) {
      expect(state.rule).not.toContain(relationship.creature.name);
      expect(state.rule).not.toContain(relationship.habitat.name);
    }
  });

  it("shuffles on every deal with the injected random", () => {
    const first = dealt(CONTENT_PAIRS, { seed: 7 });
    const again = dealt(CONTENT_PAIRS, { seed: 7 });
    expect(again.cards.map((card) => card.key)).toEqual(first.cards.map((card) => card.key));
    const other = dealt(CONTENT_PAIRS, { seed: 99 });
    expect(other.cards.map((card) => card.key)).not.toEqual(first.cards.map((card) => card.key));
  });
});

describe("flipping (#813)", () => {
  it("ignores double taps, taps on matched cards and off-board taps", () => {
    const state = dealt(CONTENT_PAIRS);
    const pairId = state.cards[0]!.pairId;
    const { creature, habitat } = pairIndices(state, pairId);
    const oneUp = flipHabitatConcentration(state, creature);
    expect(oneUp.faceUp).toEqual([creature]);
    expect(flipHabitatConcentration(oneUp, creature)).toBe(oneUp);
    const matched = flipHabitatConcentration(oneUp, habitat);
    expect(matched.matched).toEqual([pairId]);
    expect(flipHabitatConcentration(matched, creature)).toBe(matched);
    expect(flipHabitatConcentration(matched, habitat)).toBe(matched);
    expect(flipHabitatConcentration(matched, 999)).toBe(matched);
    expect(flipHabitatConcentration(matched, -1)).toBe(matched);
  });

  it("holds a mismatch up for comparing, ignores extra flips, then turns it back", () => {
    const state = dealt(CONTENT_PAIRS);
    const first = 0;
    const firstPair = state.cards[first]!.pairId;
    const other = state.cards.findIndex((card) => card.pairId !== firstPair);
    const comparing = flipHabitatConcentration(flipHabitatConcentration(state, first), other);
    expect(comparing.phase).toBe("comparing");
    expect(comparing.faceUp).toEqual([first, other]);
    expect(comparing.matched).toEqual([]);
    const third = state.cards.findIndex((_, index) => index !== first && index !== other);
    expect(flipHabitatConcentration(comparing, third)).toBe(comparing);
    expect(flipHabitatConcentration(comparing, first)).toBe(comparing);
    const settled = settleHabitatConcentration(comparing);
    expect(settled).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(settleHabitatConcentration(settled)).toBe(settled);
    expect(flipHabitatConcentration(settled, first).faceUp).toEqual([first]);
  });

  it("matches a creature only with its own home, and explains the match only then", () => {
    const state = dealt(CONTENT_PAIRS);
    const pairId = state.cards[0]!.pairId;
    const relationship = CONTENT_PAIRS.find((r) => habitatPairId(r) === pairId)!;
    const { creature, habitat } = pairIndices(state, pairId);
    // A creature and another pair's home do not match.
    const otherHabitat = state.cards.findIndex((card) => card.side === "habitat" && card.pairId !== pairId);
    const wrong = flipHabitatConcentration(flipHabitatConcentration(state, creature), otherHabitat);
    expect(wrong.phase).toBe("comparing");
    expect(wrong.matched).toEqual([]);
    // The explanation stays hidden until the pair is matched.
    expect(habitatMatchExplanation(state, pairId)).toBeNull();
    const oneUp = flipHabitatConcentration(state, creature);
    expect(habitatMatchExplanation(oneUp, pairId)).toBeNull();
    const matched = flipHabitatConcentration(oneUp, habitat);
    expect(matched.matched).toEqual([pairId]);
    expect(matched.faceUp).toEqual([]);
    expect(habitatMatchExplanation(matched, pairId)).toBe(relationship.explanation);
    expect(habitatMatchExplanation(matched, "creature.nope~biome.nope")).toBeNull();
  });

  it("wins on the final pair and ignores further taps", () => {
    let state = dealt(CONTENT_PAIRS.slice(0, 2), { seed: 5 });
    for (const pairId of [...new Set(state.cards.map((card) => card.pairId))]) {
      const { creature, habitat } = pairIndices(state, pairId);
      state = flipHabitatConcentration(flipHabitatConcentration(state, creature), habitat);
    }
    expect(state.phase).toBe("won");
    expect(state.matched).toHaveLength(2);
    expect(flipHabitatConcentration(state, 0)).toBe(state);
    expect(settleHabitatConcentration(state)).toBe(state);
  });

  it("keeps face-down names out of assistive labels", () => {
    const state = dealt(CONTENT_PAIRS);
    for (let index = 0; index < state.cards.length; index++) {
      expect(habitatCardLabel(state, index)).toBe(`Face-down card ${index + 1}`);
      expect(habitatCardLabel(state, index)).not.toContain(state.cards[index]!.picture.name);
    }
    const pairId = state.cards[0]!.pairId;
    const { creature, habitat } = pairIndices(state, pairId);
    const up = flipHabitatConcentration(state, creature);
    expect(habitatCardLabel(up, creature)).toBe(state.cards[creature]!.picture.name);
    const matched = flipHabitatConcentration(up, habitat);
    expect(habitatCardLabel(matched, creature)).toBe(`${state.cards[creature]!.picture.name}, matched`);
  });

  it("never mutates the relationships or the state it is given", () => {
    const pool = [...CONTENT_PAIRS, WILL_O_WISP_IN_WOODS];
    const poolBefore = JSON.stringify(pool);
    const state = dealt(pool);
    const before = JSON.stringify(state);
    unambiguousHabitatPairs(pool);
    habitatModeAvailable(pool);
    flipHabitatConcentration(flipHabitatConcentration(state, 0), 1);
    settleHabitatConcentration(state);
    dealHabitatConcentration(pool, { pairs: 2, random: seeded(1) });
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(pool)).toBe(poolBefore);
  });
});

describe("switching modes (#813)", () => {
  it("deals fresh after a partial round, so a mode switch starts clean", () => {
    const state = dealt(CONTENT_PAIRS);
    const pairId = state.cards[0]!.pairId;
    const { creature, habitat } = pairIndices(state, pairId);
    let partial = flipHabitatConcentration(state, creature);
    partial = flipHabitatConcentration(partial, habitat);
    expect(partial.matched).toEqual([pairId]);
    expect(habitatMatchExplanation(partial, pairId)).not.toBeNull();

    // Switching to this mode (or back to classic) deals a new board.
    const fresh = dealt(CONTENT_PAIRS, { seed: 99 });
    expect(fresh).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(habitatMatchExplanation(fresh, pairId)).toBeNull();

    // A different board size after a partial round, too.
    const larger = dealt(CONTENT_PAIRS, { pairs: 5, seed: 3 });
    expect(larger.cards).toHaveLength(10);
    expect(larger).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
  });
});

describe("content references (#813)", () => {
  const guide = JSON.parse(
    readFileSync(fileURLToPath(new URL("../../../../content/field-guide.json", import.meta.url)), "utf8"),
  ) as FieldGuide;

  it("resolves every authored creature and home against content/field-guide.json", () => {
    for (const relationship of CONTENT_REFERENCES) {
      const creature = guide.entries[relationship.creature.id];
      expect(creature, relationship.creature.id).toBeDefined();
      expect(creature?.category).toBe("creatures");
      expect(creature?.title).toBe(relationship.creature.name);
      expect(creature?.art).toBe(relationship.creature.art);

      const habitat = guide.entries[relationship.habitat.id];
      expect(habitat, relationship.habitat.id).toBeDefined();
      expect(habitat?.category).toBe("places");
      expect(habitat?.kind).toBe("biome");
      expect(habitat?.title).toBe(relationship.habitat.name);
      expect(habitat?.art).toBe(relationship.habitat.art);
    }
  });

  it("deals a real board from the guide's own entries", () => {
    // The pairs as the guide names and pictures them deal without refusal.
    const fromGuide = CONTENT_PAIRS.map((relationship) => ({
      ...relationship,
      creature: { ...relationship.creature, name: guide.entries[relationship.creature.id]!.title },
      habitat: { ...relationship.habitat, name: guide.entries[relationship.habitat.id]!.title },
    }));
    expect(habitatModeAvailable(fromGuide)).toBe(true);
    expect(dealt(fromGuide).cards).toHaveLength(6);
  });
});
