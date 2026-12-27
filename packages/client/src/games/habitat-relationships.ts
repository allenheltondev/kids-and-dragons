/**
 * Which creature and home pictures a household may be dealt (#813): the
 * authored lines in content/habitats.json, met with what the spoiler-safe
 * catalog (#802) says has been discovered. Names and pictures come from the
 * catalog alone, so an undiscovered creature or home is never in the result.
 *
 * Many creatures share a home or have more than one, so the authored list
 * cannot be dealt whole. This picks up to one board of relationships in which
 * every card has one defensible partner: no home or picture appears twice,
 * and no creature on the board also lives in another creature's home there.
 */

import homes from "../../../../content/habitats.json";
import type { CampGameCatalog } from "./camp-game-catalog";
import { shuffled } from "./concentration";
import { HABITAT_BOARD_PAIRS, HABITAT_MIN_PAIRS, type HabitatRelationship } from "./habitat-concentration";

const HOMES: Record<string, Record<string, string>> = homes.creatures;

const livesIn = (creatureId: string, habitatId: string): boolean => Object.hasOwn(HOMES[creatureId] ?? {}, habitatId);

function compatible(a: HabitatRelationship, b: HabitatRelationship): boolean {
  if (a.creature.id === b.creature.id || a.habitat.id === b.habitat.id) return false;
  if (livesIn(a.creature.id, b.habitat.id) || livesIn(b.creature.id, a.habitat.id)) return false;
  return new Set([a.creature.art, a.habitat.art, b.creature.art, b.habitat.art]).size === 4;
}

/** The first `size` candidates, in order, that can all share a board; null when none can. */
function boardOf(
  candidates: readonly HabitatRelationship[],
  size: number,
  chosen: HabitatRelationship[] = [],
  from = 0,
): HabitatRelationship[] | null {
  if (chosen.length === size) return chosen;
  for (let i = from; i < candidates.length; i++) {
    const next = candidates[i]!;
    if (!chosen.every((other) => compatible(other, next))) continue;
    const board = boardOf(candidates, size, [...chosen, next], i + 1);
    if (board) return board;
  }
  return null;
}

/**
 * The relationships to deal from: a full board when the discoveries allow one,
 * else two pairs, else none. `random` varies which creatures and homes turn up,
 * never how many.
 */
export function habitatRelationships(
  catalog: Pick<CampGameCatalog, "creatures" | "settings">,
  random: () => number = Math.random,
): HabitatRelationship[] {
  const places = new Map(catalog.settings.map((place) => [place.id, place]));
  const candidates = catalog.creatures.flatMap((creature) =>
    Object.entries(HOMES[creature.id] ?? {}).flatMap(([habitatId, explanation]) => {
      const habitat = places.get(habitatId);
      if (!habitat?.art || !creature.art || habitat.art === creature.art) return [];
      return [{
        creature: { id: creature.id, name: creature.name, art: creature.art },
        habitat: { id: habitat.id, name: habitat.name, art: habitat.art },
        explanation,
      }];
    }),
  );
  const mixed = shuffled(candidates, random);
  for (let size = HABITAT_BOARD_PAIRS; size >= HABITAT_MIN_PAIRS; size--) {
    const board = boardOf(mixed, size);
    if (board) return board;
  }
  return [];
}
