/**
 * The boards a household is offered (#813): discovered pictures only, and one
 * defensible partner per card even where canon gives creatures several homes
 * or several creatures one home.
 */

import { describe, expect, it } from "vitest";
import homes from "../../../../content/habitats.json";
import type { CampGameEntry } from "./camp-game-catalog";
import { habitatModeAvailable, unambiguousHabitatPairs } from "./habitat-concentration";
import { habitatRelationships } from "./habitat-relationships";

const HOMES: Record<string, Record<string, string>> = homes.creatures;

const entry = (id: string, kind: "creature" | "setting"): CampGameEntry => ({
  id, kind, name: id, art: `/art/${id}.webp`, source: "household",
});
const discovered = (creatures: string[], places: string[]) => ({
  creatures: creatures.map((id) => entry(`creature.${id}`, "creature")),
  settings: places.map((id) => entry(id, "setting")),
});

function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

describe("habitatRelationships (#813)", () => {
  it("deals only boards with one defensible partner per card", () => {
    const everything = discovered(
      Object.keys(HOMES).map((id) => id.replace("creature.", "")),
      [...new Set(Object.values(HOMES).flatMap(Object.keys))],
    );
    const seenCreatures = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const board = habitatRelationships(everything, seeded(seed * 7919));
      expect(board).toHaveLength(3);
      expect(unambiguousHabitatPairs(board)).toHaveLength(3);
      for (const { creature, habitat } of board) {
        seenCreatures.add(creature.id);
        const partners = board.filter((other) => Object.hasOwn(HOMES[creature.id]!, other.habitat.id));
        expect(partners.map((other) => other.habitat.id)).toEqual([habitat.id]);
      }
    }
    // Which creatures turn up varies from deal to deal.
    expect(seenCreatures.size).toBeGreaterThan(10);
  });

  it("offers nothing to match while the homes are locked", () => {
    expect(habitatRelationships(discovered(["cloud_whale", "river_drake"], []))).toEqual([]);
    expect(habitatRelationships(discovered(["cloud_whale", "river_drake"], ["biome.sky_islands"]))).toEqual([]);
    expect(habitatRelationships(discovered([], ["biome.sky_islands", "location.stone_crossing"]))).toEqual([]);
  });

  it("is not offered when the only creatures share their home", () => {
    const sharing = discovered(["echo_hunter", "kavari"], ["location.skullwater_cave"]);
    expect(habitatModeAvailable(habitatRelationships(sharing))).toBe(false);
    // Each creature also living in the other's home is just as ambiguous.
    const twins = discovered(["embermoth", "glassback_crab"], ["biome.red_sky_foothills", "location.mount_red_sky"]);
    expect(habitatModeAvailable(habitatRelationships(twins))).toBe(false);
  });

  it("finds two pairs among discoveries that include an ambiguous third", () => {
    const some = discovered(["echo_hunter", "kavari", "cloud_whale"], ["location.skullwater_cave", "biome.sky_islands"]);
    for (let seed = 1; seed <= 20; seed++) {
      const board = habitatRelationships(some, seeded(seed));
      expect(board.map((r) => r.habitat.id).sort()).toEqual(["biome.sky_islands", "location.skullwater_cave"]);
    }
  });

  it("takes names and pictures from the catalog, and skips entries without one", () => {
    const some = discovered(["cloud_whale", "river_drake"], ["biome.sky_islands", "location.stone_crossing"]);
    for (const { creature, habitat, explanation } of habitatRelationships(some)) {
      expect(creature.name).toBe(creature.id);
      expect(habitat.art).toBe(`/art/${habitat.id}.webp`);
      expect(explanation).toBe(HOMES[creature.id]![habitat.id]);
    }
    some.settings[0]!.art = null;
    expect(habitatRelationships(some)).toEqual([]);
  });
});
