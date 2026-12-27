/**
 * The authored creature homes (content/habitats.json, #813) as far as this
 * household has found them. Names and pictures come only from the spoiler-safe
 * catalog (#802): a pair whose creature or home is undiscovered is left out
 * whole.
 */

import habitatContent from "../../../../content/habitats.json";
import type { HabitatCatalog } from "@kad/shared";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { HabitatRelationship } from "./habitat-concentration";

export function habitatRelationships(
  catalog: CampGameCatalog,
  authored: HabitatCatalog = habitatContent,
): HabitatRelationship[] {
  const creatures = new Map(catalog.creatures.map((entry) => [entry.id, entry]));
  const settings = new Map(catalog.settings.map((entry) => [entry.id, entry]));
  return authored.habitats.flatMap(({ creature, home, alsoHomes, explanation }) => {
    const found = creatures.get(creature);
    const habitat = settings.get(home);
    if (!found || !habitat) return [];
    return [{
      creature: { id: found.id, name: found.name, art: found.art },
      habitat: { id: habitat.id, name: habitat.name, art: habitat.art },
      explanation,
      otherHabitatIds: alsoHomes,
    }];
  });
}
