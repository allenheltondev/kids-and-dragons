/**
 * content/habitats.json against the content that exists (#813): every pair is
 * a Field Guide creature and place with pictures, is true in canon, and leaves
 * each card one defensible partner whichever pairs share a board.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadCanon } from "@kad/canon";

import type { FieldGuide, HabitatCatalog } from "../../packages/shared/src/index.ts";
import { ContentSet } from "./content-set.ts";
import { validateContent } from "./validate-content.ts";

const REPO = join(import.meta.dirname, "..", "..");
const readJson = <T>(path: string): T => JSON.parse(readFileSync(join(REPO, path), "utf8")) as T;

const { pairs } = readJson<HabitatCatalog>("content/habitats.json");
const guide = readJson<FieldGuide>("content/field-guide.json");
const registry = loadCanon(join(REPO, "canon"));

interface Placed {
  id: string;
  parent_biome?: string;
  relationships?: { primary_locations?: string[] };
  inhabitants?: Record<string, string[] | undefined>;
}
const entities = [...registry.byId.values()] as unknown as Placed[];

/** Everywhere canon says a creature lives, counting the land around a location. */
function homesOf(creature: string): Set<string> {
  const homes = new Set(entities.find((e) => e.id === creature)?.relationships?.primary_locations ?? []);
  for (const place of entities) {
    if (Object.values(place.inhabitants ?? {}).some((list) => list?.includes(creature))) homes.add(place.id);
  }
  for (const home of [...homes]) {
    const parent = entities.find((e) => e.id === home)?.parent_biome;
    if (parent) homes.add(parent);
  }
  return homes;
}

describe("content/habitats.json (#813)", () => {
  it("references creatures and places the Field Guide holds, each pictured and explained", () => {
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    for (const pair of pairs) {
      expect(guide.entries[pair.creature], pair.creature).toMatchObject({ category: "creatures" });
      expect(guide.entries[pair.habitat], pair.habitat).toMatchObject({ category: "places" });
      expect(guide.entries[pair.creature]!.art, pair.creature).toBeTruthy();
      expect(guide.entries[pair.habitat]!.art, pair.habitat).toBeTruthy();
      expect(pair.explanation.trim(), pair.creature).not.toBe("");
    }
  });

  it("points at pictures the asset store holds", () => {
    const { files } = readJson<{ files: Record<string, unknown> }>("assets.lock.json");
    for (const id of pairs.flatMap((pair) => [pair.creature, pair.habitat])) {
      expect(files, id).toHaveProperty([guide.entries[id]!.art!.slice(1)]);
    }
  });

  it("is true in canon, with one defensible partner for every card", () => {
    for (const pair of pairs) {
      const homes = homesOf(pair.creature);
      expect([...homes], `${pair.creature} lives in ${pair.habitat}`).toContain(pair.habitat);
      const others = pairs.map((p) => p.habitat).filter((habitat) => habitat !== pair.habitat && homes.has(habitat));
      expect(others, `${pair.creature} could also go with`).toEqual([]);
    }
    expect(new Set(pairs.map((p) => p.creature)).size).toBe(pairs.length);
    expect(new Set(pairs.map((p) => p.habitat)).size).toBe(pairs.length);
  });

  it("is refused by content:validate when a reference is unknown or a home is shared", () => {
    const real = ContentSet.load(REPO);
    const failures = (catalog: HabitatCatalog): string => {
      const set = real.clone();
      set.writeJson("content/habitats.json", catalog);
      return JSON.stringify(validateContent(set, { writeProofs: false, classPlaces: false }));
    };
    const [first, second] = pairs as [HabitatCatalog["pairs"][number], HabitatCatalog["pairs"][number]];
    expect(failures({ pairs: [{ ...first, creature: "creature.nobody" }] })).toContain("is not a creatures entry");
    expect(failures({ pairs: [first, { ...second, habitat: first.habitat }] })).toContain("is used by two pairs");
  }, 60_000);
});
