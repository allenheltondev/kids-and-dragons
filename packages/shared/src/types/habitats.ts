/**
 * `content/habitats.json` (#813): the authored creature-and-home pairs Creature
 * Concentration's harder mode may deal. Only ids and words live here; names and
 * pictures come from the household's own discoveries.
 */

export interface HabitatAuthoredPair {
  /** A Field Guide creature id (`creature.cloud_whale`). */
  creature: string;
  /** A Field Guide place id (`biome.sky_islands`, `location.mosshome`). */
  habitat: string;
  /** The short line a child reads once the two are matched. */
  explanation: string;
}

export interface HabitatCatalog {
  pairs: HabitatAuthoredPair[];
}
