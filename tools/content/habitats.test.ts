/**
 * content/habitats.json (#813) against what it refers to: every creature has
 * one entry, its ids are Field Guide pages with pictures, and `home` plus
 * `alsoHomes` is exactly where canon puts it, so the game's ambiguity rules
 * see every right answer.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCanon } from "@kad/canon";
import type { FieldGuide } from "../../packages/shared/src/field-guide.ts";
import type { HabitatCatalog } from "../../packages/shared/src/types/habitats.ts";
import { habitatProblems } from "./habitats.mjs";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(REPO, "content", file), "utf8")) as T;
const catalog = read<HabitatCatalog>("habitats.json");
const guide = read<FieldGuide>("field-guide.json");
const registry = loadCanon(path.join(REPO, "canon"));

interface Loose {
  id: string;
  parent_biome?: string;
  relationships?: { primary_locations?: string[] };
  inhabitants?: Record<string, string[]>;
}

/** Everywhere canon says a creature lives, plus the biome around each location it lives in. */
function canonHomes(creature: string): string[] {
  const places = [...(registry.byTaxonomy.get("biome") ?? []), ...(registry.byTaxonomy.get("location") ?? [])] as unknown as Loose[];
  const own = (registry.byId.get(creature) as unknown as Loose).relationships?.primary_locations ?? [];
  const listed = places.filter((place) => Object.values(place.inhabitants ?? {}).flat().includes(creature)).map((p) => p.id);
  const homes = new Set([...own, ...listed]);
  for (const id of [...homes]) {
    const parent = places.find((place) => place.id === id)?.parent_biome;
    if (parent) homes.add(parent);
  }
  return [...homes].sort();
}

describe("creature habitats (#813)", () => {
  it("refers only to existing Field Guide pages with pictures", () => {
    expect(habitatProblems(catalog, guide)).toEqual([]);
  });

  it("covers every creature in the guide", () => {
    const creatures = Object.values(guide.entries).filter((e) => e.category === "creatures").map((e) => e.id);
    expect(catalog.habitats.map((h) => h.creature).sort()).toEqual(creatures.sort());
  });

  it.each(catalog.habitats)("$creature lists exactly its canon homes", ({ creature, home, alsoHomes }) => {
    expect([home, ...alsoHomes].sort()).toEqual(canonHomes(creature));
  });

  it("reports unknown, mistyped, duplicated and repeated references", () => {
    const broken: HabitatCatalog = {
      version: 1,
      habitats: [
        { creature: "creature.nobody", home: "biome.plains", alsoHomes: ["biome.plains"], explanation: "x" },
        { creature: "creature.jackalope", home: "creature.kavari", alsoHomes: [], explanation: "x" },
        { creature: "creature.jackalope", home: "biome.plains", alsoHomes: [], explanation: "x" },
      ],
    };
    expect(habitatProblems(broken, guide).map((p) => p.at)).toEqual([
      "/habitats/0/creature",
      "/habitats/0/alsoHomes",
      "/habitats/1/home",
      "/habitats/2/creature",
    ]);
  });
});
