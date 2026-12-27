/**
 * The authored creature homes (content/habitats.json, #813) seen through what
 * this household has discovered. Names and pictures come only from the
 * spoiler-safe catalog (#802): a side not found yet is marked undiscovered and
 * carries neither.
 */

import type { HabitatCatalog } from "@kad/shared";
import habitatsJson from "../../../../content/habitats.json";
import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";
import type { HabitatPicture, HabitatRelationship } from "./habitat-concentration";

function side(found: readonly CampGameEntry[], id: string): { picture: HabitatPicture; discovered: boolean } {
  const entry = found.find((candidate) => candidate.id === id);
  return entry
    ? { picture: { id, name: entry.name, art: entry.art }, discovered: true }
    : { picture: { id, name: "", art: null }, discovered: false };
}

export function habitatRelationships(
  catalog: Pick<CampGameCatalog, "creatures" | "settings">,
  authored: HabitatCatalog = habitatsJson,
): HabitatRelationship[] {
  return authored.pairs.map((pair) => {
    const creature = side(catalog.creatures, pair.creature);
    const habitat = side(catalog.settings, pair.habitat);
    return {
      creature: creature.picture,
      habitat: habitat.picture,
      explanation: pair.explanation,
      creatureDiscovered: creature.discovered,
      habitatDiscovered: habitat.discovered,
    };
  });
}
