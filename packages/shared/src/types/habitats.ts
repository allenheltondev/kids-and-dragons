/**
 * `content/habitats.json`: which place each creature calls home, for Creature
 * Concentration's habitat mode (#813). Authored by hand from canon.
 */

export interface CreatureHabitat {
  /** Canon creature id, as in the Field Guide. */
  creature: string;
  /** Canon id of the one biome or location the game shows as its home. */
  home: string;
  /** Every other place canon puts it: a board never offers one as another card's home. */
  alsoHomes: string[];
  /** One short sentence, shown when the pair is matched. */
  explanation: string;
}

export interface HabitatCatalog {
  version: number;
  habitats: CreatureHabitat[];
}
