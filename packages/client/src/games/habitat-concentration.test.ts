/**
 * Habitat mode's pure game (#813): valid and ambiguous boards, locked homes,
 * forgiving flips, explanations and the authored homes themselves.
 */

import { describe, expect, it } from "vitest";
import habitatContent from "../../../../content/habitats.json";
import guideJson from "../../../../content/field-guide.json";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";
import {
  dealHabitatConcentration,
  flipHabitatConcentration,
  habitatMatchExplanation,
  habitatModeAvailable,
  settleHabitatConcentration,
  unambiguousHabitatPairs,
  type HabitatConcentrationState,
  type HabitatRelationship,
} from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";

const pair = (n: number, extra: Partial<HabitatRelationship> = {}): HabitatRelationship => ({
  creature: { id: `creature.${n}`, name: `Creature ${n}`, art: `/art/c${n}.png` },
  habitat: { id: `biome.${n}`, name: `Home ${n}`, art: `/art/h${n}.png` },
  explanation: `Creature ${n} lives in Home ${n}.`,
  ...extra,
});
const pairs = (count: number): HabitatRelationship[] => Array.from({ length: count }, (_, i) => pair(i));

/** Deterministic rng: a seeded LCG. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function dealt(relationships = pairs(3), seed = 7): HabitatConcentrationState {
  const deal = dealHabitatConcentration(relationships, { random: seeded(seed) });
  if (!deal.ok) throw new Error("expected a deal");
  return deal.state;
}

const indexOf = (state: HabitatConcentrationState, pictureId: string): number =>
  state.cards.findIndex((card) => card.picture.id === pictureId);
const creaturesOn = (state: HabitatConcentrationState): string[] =>
  state.cards.filter((c) => c.side === "creature").map((c) => c.picture.id).sort();

describe("which relationships may be dealt (#813)", () => {
  it("deals one creature card and one home card per pair, three by default", () => {
    const state = dealt(pairs(8));
    expect(state.cards).toHaveLength(6);
    for (const pairId of new Set(state.cards.map((c) => c.pairId))) {
      expect(state.cards.filter((c) => c.pairId === pairId).map((c) => c.side).sort()).toEqual(["creature", "habitat"]);
    }
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(state.rule).toMatch(/creature.*home/i);
    expect(state.rule).not.toMatch(/Creature \d|Home \d/);
  });

  it("deals two pairs when only two exist, and honors an explicit size", () => {
    expect(dealt(pairs(2)).cards).toHaveLength(4);
    const five = dealHabitatConcentration(pairs(6), { pairs: 5, random: seeded(1) });
    expect(five.ok && five.state.cards.length).toBe(10);
  });

  it("refuses too few pairs without padding or capping", () => {
    expect(dealHabitatConcentration(pairs(1))).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 1 });
    expect(dealHabitatConcentration([])).toEqual({ ok: false, reason: "too-few-pairs", needed: 2, have: 0 });
    expect(dealHabitatConcentration(pairs(3), { pairs: 4 })).toEqual({ ok: false, reason: "too-few-pairs", needed: 4, have: 3 });
    expect(habitatModeAvailable(pairs(1))).toBe(false);
    expect(habitatModeAvailable(pairs(2))).toBe(true);
  });

  it("leaves out both creatures that share a home, and a creature with two homes", () => {
    const shared = pair(1, { habitat: pair(0).habitat });
    expect(unambiguousHabitatPairs([pair(0), shared, pair(2)])).toEqual([pair(2)]);
    const twice = pair(0, { habitat: pair(5).habitat });
    expect(unambiguousHabitatPairs([pair(0), twice, pair(2)])).toEqual([pair(2)]);
  });

  it("leaves out pictures that look like another card", () => {
    const sameHomeArt = pair(1, { habitat: { id: "biome.1", name: "Home 1", art: "/art/h0.png" } });
    expect(unambiguousHabitatPairs([pair(0), sameHomeArt, pair(2)])).toEqual([pair(2)]);
    const sameBoth = pair(3, { habitat: { id: "biome.3", name: "Home 3", art: "/art/c3.png" } });
    expect(unambiguousHabitatPairs([sameBoth])).toEqual([]);
  });

  it("leaves out unauthored, pictureless and locked relationships", () => {
    const bad = [
      pair(0, { explanation: "   " }),
      pair(1, { creature: { id: "creature.1", name: "Creature 1", art: null } }),
      pair(2, { habitat: { id: "biome.2", name: "Home 2", art: null } }),
      pair(3, { creatureDiscovered: false }),
      pair(4, { habitatDiscovered: false }),
    ];
    expect(unambiguousHabitatPairs(bad)).toEqual([]);
    expect(habitatModeAvailable(bad)).toBe(false);
    // A locked creature does not make its home ambiguous for the found one.
    const locked = pair(6, { habitat: pair(5).habitat, creatureDiscovered: false });
    expect(unambiguousHabitatPairs([pair(5), locked])).toEqual([pair(5)]);
  });

  it("never puts out a home where another creature on the board also lives", () => {
    const roamer = pair(0, { otherHabitatIds: ["biome.1"] });
    expect(habitatModeAvailable([roamer, pair(1)])).toBe(false);
    expect(dealHabitatConcentration([roamer, pair(1)])).toMatchObject({ ok: false, have: 1 });
    for (let seed = 1; seed <= 20; seed++) {
      const creatures = creaturesOn(dealt([roamer, pair(1), pair(2), pair(3)], seed));
      expect(creatures.includes("creature.0") && creatures.includes("creature.1")).toBe(false);
    }
  });
});

describe("flipping (#813)", () => {
  it("matches a creature with its home and only then says why", () => {
    const state = dealt();
    const creature = indexOf(state, "creature.0");
    const home = indexOf(state, "biome.0");
    const pairId = state.cards[creature]!.pairId;
    const one = flipHabitatConcentration(state, creature);
    expect(habitatMatchExplanation(one, pairId)).toBeNull();
    expect(flipHabitatConcentration(one, creature)).toBe(one); // double tap
    const matched = flipHabitatConcentration(one, home);
    expect(matched.matched).toEqual([pairId]);
    expect(habitatMatchExplanation(matched, pairId)).toBe("Creature 0 lives in Home 0.");
    expect(flipHabitatConcentration(matched, creature)).toBe(matched);
    expect(flipHabitatConcentration(matched, 99)).toBe(matched);
  });

  it("holds a mismatch until settled, then wins on the final pair", () => {
    let state = dealt();
    const wrong = flipHabitatConcentration(
      flipHabitatConcentration(state, indexOf(state, "creature.0")),
      indexOf(state, "biome.1"),
    );
    expect(wrong.phase).toBe("comparing");
    expect(flipHabitatConcentration(wrong, indexOf(state, "creature.2"))).toBe(wrong);
    state = settleHabitatConcentration(wrong);
    expect(state).toMatchObject({ faceUp: [], matched: [], phase: "playing" });
    expect(settleHabitatConcentration(state)).toBe(state);
    for (const n of [0, 1, 2]) {
      state = flipHabitatConcentration(flipHabitatConcentration(state, indexOf(state, `creature.${n}`)), indexOf(state, `biome.${n}`));
    }
    expect(state.phase).toBe("won");
  });

  it("never mutates what it is given", () => {
    const relationships = pairs(4);
    const before = JSON.stringify(relationships);
    const state = dealt(relationships);
    const snapshot = JSON.stringify(state);
    settleHabitatConcentration(flipHabitatConcentration(flipHabitatConcentration(state, 0), 1));
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(JSON.stringify(relationships)).toBe(before);
  });
});

describe("the authored homes (#813)", () => {
  const guide = guideJson as unknown as FieldGuide;
  const found = (ids: string[]) =>
    habitatRelationships(
      campGameCatalog(
        { fieldGuide: Object.fromEntries(ids.map((id) => [id, { firstFoundBy: "p", foundAt: "2026-01-01" }])) } as unknown as JournalResponse,
        { fieldGuide: guide },
      ),
    );

  it("resolves every entry to an existing page once both sides are found", () => {
    const all = found(Object.keys(guide.entries));
    expect(all).toHaveLength(habitatContent.habitats.length);
    for (const relationship of all) {
      expect(relationship.creature.name).toBe(guide.entries[relationship.creature.id]!.title);
      expect(relationship.habitat.art).toBe(guide.entries[relationship.habitat.id]!.art);
    }
    // Shared homes are out, and no dealt creature could also live in another dealt home.
    const state = dealt(all);
    const homes = state.cards.filter((c) => c.side === "habitat").map((c) => c.picture.id);
    for (const relationship of all.filter((r) => creaturesOn(state).includes(r.creature.id))) {
      expect(relationship.otherHabitatIds!.filter((id) => homes.includes(id))).toEqual([]);
    }
    expect(unambiguousHabitatPairs(all).map((r) => r.creature.id)).not.toContain("creature.loftmire");
  });

  it("names nothing whose creature or home is still locked", () => {
    expect(found(["creature.cloud_whale", "creature.reefglider", "biome.sky_islands"]).map((r) => r.creature.id)).toEqual([
      "creature.cloud_whale",
    ]);
    expect(found(["biome.sky_islands", "biome.mermaid_cove"])).toEqual([]);
  });
});
