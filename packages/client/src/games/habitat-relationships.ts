/**
 * The authored creature-to-home relationships the habitat mode deals (#813,
 * epic #801).
 *
 * Every pair is verified against the canon wiki, which lists each creature's
 * home under `related` with `relationship: primary_locations`, and against
 * `content/field-guide.json`, which the test suite checks for the id, name
 * and picture of both sides. Each creature appears exactly once and each home
 * exactly once, so any board dealt from this set offers one defensible
 * partner per card; the core re-checks that mechanically and excludes
 * anything ambiguous callers add on top.
 *
 * Discovery is deliberately not recorded here. The caller marks
 * `creatureDiscovered` / `habitatDiscovered` false for pictures the
 * household has not found yet, and the core locks those pairs out of the
 * deal, so only already discovered pictures ever play.
 */

import type { HabitatRelationship } from "./habitat-concentration";

export const HABITAT_RELATIONSHIPS: readonly HabitatRelationship[] = [
  {
    creature: {
      id: "creature.cloud_whale",
      name: "Cloud Whale",
      art: "/assets/entities/cloud_whale/portrait.webp",
    },
    habitat: {
      id: "biome.sky_islands",
      name: "Sky Islands",
      art: "/assets/biomes/sky_islands/portrait.webp",
    },
    explanation:
      "Cloud whales swim the same high currents that carry the Sky Islands, and navigators steer by their songs.",
  },
  {
    creature: {
      id: "creature.reefglider",
      name: "Reefglider",
      art: "/assets/entities/reefglider/portrait.webp",
    },
    habitat: {
      id: "biome.mermaid_cove",
      name: "Mermaid Cove",
      art: "/assets/biomes/mermaid_cove/portrait.webp",
    },
    explanation:
      "Reefgliders glide over the coral of Mermaid Cove, and the patterns on their backs match the reef they grew up over.",
  },
  {
    creature: {
      id: "creature.loftmire",
      name: "Loftmire",
      art: "/assets/entities/loftmire/portrait.webp",
    },
    habitat: {
      id: "biome.whispering_marsh",
      name: "Whispering Marsh",
      art: "/assets/biomes/whispering_marsh/portrait.webp",
    },
    explanation:
      "A loftmire drifts low over the Whispering Marsh, shedding sand that falls upward toward the cloud it came from.",
  },
  {
    creature: {
      id: "creature.river_drake",
      name: "River Drake",
      art: "/assets/entities/river_drake/portrait.webp",
    },
    habitat: {
      id: "location.stone_crossing",
      name: "Stone Crossing",
      art: "/assets/biomes/stone_crossing/portrait.webp",
    },
    explanation:
      "A river drake claims the deep pools and bridge shadows at Stone Crossing and collects a toll from every boat that passes.",
  },
  {
    creature: {
      id: "creature.bone_crawler",
      name: "Bone Crawler",
      art: "/assets/entities/bone_crawler/portrait.webp",
    },
    habitat: {
      id: "location.bone_yard",
      name: "The Bone Yard",
      art: "/assets/biomes/bone_yard/portrait.webp",
    },
    explanation:
      "Bone crawlers fit their shells together from fossil fragments at the Bone Yard, where the river lays down old bones.",
  },
  {
    creature: {
      id: "creature.echo_hunter",
      name: "Echo Hunter",
      art: "/assets/entities/echo_hunter/portrait.webp",
    },
    habitat: {
      id: "location.skullwater_cave",
      name: "Skullwater Cave",
      art: "/assets/biomes/skullwater_cave/portrait.webp",
    },
    explanation:
      "An echo hunter maps the tunnels beneath Skullwater Cave by sound, filing every drip and every footfall.",
  },
  {
    creature: {
      id: "creature.legend_dragon",
      name: "Legend Dragon",
      art: "/assets/entities/legend_dragon/portrait.webp",
    },
    habitat: {
      id: "location.mount_red_sky",
      name: "Mount Red Sky",
      art: "/assets/biomes/mount_red_sky/portrait.webp",
    },
    explanation:
      "A legend dragon claims the territory on or beneath Mount Red Sky and has kept it since before anyone living.",
  },
  {
    creature: {
      id: "creature.mosshorn",
      name: "Mosshorn",
      art: "/assets/entities/mosshorn/portrait.webp",
    },
    habitat: {
      id: "location.mosshome",
      name: "MossHome",
      art: "/assets/biomes/mosshome/portrait.webp",
    },
    explanation:
      "Mosshorns graze among the ancient living trees of MossHome, and bigfoots prune their antler gardens with respect.",
  },
];
