/**
 * The spoiler-safe catalog the camp games draw from (#802, part of #801):
 * two crews at one household see different friends and pieces, a changed hero
 * brings a different buddy, a stale save and an undiscovered creature leak
 * nothing, and the source snapshot is never mutated.
 */

import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalCrewCamp, JournalFriend, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

/** A minimal content Field Guide: two creatures, two places, one people. */
const GUIDE: FieldGuide = {
  version: 1,
  entries: {
    "creature.bone_crawler": { id: "creature.bone_crawler", category: "creatures", kind: "creature", title: "Bone Crawler", art: "/assets/entities/bone_crawler/portrait.webp" },
    "creature.duckling": { id: "creature.duckling", category: "creatures", kind: "creature", title: "Duckling" },
    "creature.mosshorn": { id: "creature.mosshorn", category: "creatures", kind: "creature", title: "Mosshorn", art: "/assets/entities/mosshorn/portrait.webp" },
    "biome.eastern_plains": { id: "biome.eastern_plains", category: "places", kind: "biome", title: "The Eastern Plains", art: "/assets/biomes/eastern_plains/portrait.webp" },
    "biome.ashspan_bridge": { id: "biome.ashspan_bridge", category: "places", kind: "location", title: "Ashspan Bridge" },
    "character.otter": { id: "character.otter", category: "peoples", kind: "species", title: "Otter" },
  },
};

function friend(id: string, name: string, figure: string): JournalFriend {
  return { id, name, figure, reactions: [`${name} hops.`], source: "Met at the Ashspan Bridge" };
}

function crew(over: Partial<JournalCrewCamp>): JournalCrewCamp {
  return {
    crew: null,
    name: "The Otter Crew",
    camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned: [], placed: {}, friends: [], shopOpen: false },
    friends: [],
    sources: {},
    ...over,
  };
}

/** A book with two crews, two heroes, and a household Field Guide. */
function book(over: Partial<JournalResponse> = {}): JournalResponse {
  return {
    heroes: [
      { id: "hero-aster", name: "Aster" },
      { id: "hero-fern", name: "Fern" },
    ] as JournalResponse["heroes"],
    fieldGuide: {
      "creature.bone_crawler": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
      "biome.eastern_plains": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
    },
    finders: { p1: "Aster" },
    whereabouts: { chapterId: "gemfall-01", biome: "eastern_plains" },
    camp: {
      crews: [
        crew({
          crew: null,
          name: "The Otter Crew",
          camp: {
            revision: 1, frameStage: 2, grownBy: [], dashCash: 0, shopOpen: false,
            owned: ["find_picnic_blanket", "shop_striped_awning", "shop_lantern_string"],
            placed: { friends_corner: "find_picnic_blanket", awning: "shop_striped_awning" },
            friends: ["bun", "mosshorn"],
          },
          friends: [friend("bun", "Bun", "cast/bun"), friend("mosshorn", "Mosshorn", "entities/mosshorn")],
          sources: { find_picnic_blanket: "Found at the Ashspan Bridge" },
        }),
        crew({
          crew: "crew-2",
          name: "The Fern Crew",
          camp: {
            revision: 1, frameStage: 1, grownBy: [], dashCash: 0, shopOpen: false,
            owned: ["shop_log_bench"],
            placed: { friends_corner: "shop_log_bench" },
            friends: ["duckling"],
          },
          friends: [friend("duckling", "Duckling", "entities/duckling")],
          sources: {},
        }),
      ],
      kits: {
        "hero-aster": { revision: 1, style: null, tent: null, color: null, slots: [null, null, null], unlocked: [], buddies: { "": "bun", "crew-2": "duckling" } },
        "hero-fern": { revision: 1, style: null, tent: null, color: null, slots: [null, null, null], unlocked: [], buddies: { "": "mosshorn" } },
      },
    },
    ...over,
  };
}

describe("household finds (creatures and settings)", () => {
  it("lists only what the saved book holds, with the guide's name and art", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE });
    expect(catalog.creatures).toEqual([
      { id: "creature.bone_crawler", name: "Bone Crawler", art: "/assets/entities/bone_crawler/portrait.webp" },
    ]);
    expect(catalog.settings).toEqual([
      { id: "biome.eastern_plains", name: "The Eastern Plains", art: "/assets/biomes/eastern_plains/portrait.webp" },
    ]);
  });

  it("never shows an undiscovered creature or unvisited place, even when the guide has it", () => {
    // The guide holds mosshorn, duckling and Ashspan Bridge; the book found none of them.
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE });
    expect(catalog.creatures.map((e) => e.id)).not.toContain("creature.mosshorn");
    expect(catalog.creatures.map((e) => e.id)).not.toContain("creature.duckling");
    expect(catalog.settings.map((e) => e.id)).not.toContain("biome.ashspan_bridge");
  });

  it("drops a find whose guide entry no longer resolves, and reads a missing guide as empty", () => {
    const stale = book({
      fieldGuide: {
        "creature.bone_crawler": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
        "creature.removed": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
      },
    });
    const catalog = campGameCatalog(stale, { fieldGuide: GUIDE });
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
    expect(campGameCatalog(stale, { fieldGuide: null }).creatures).toEqual([]);
    expect(campGameCatalog(stale, {}).settings).toEqual([]);
  });

  it("reads a null or empty snapshot as empty buckets, never the full catalog", () => {
    for (const snapshot of [null, undefined, {}]) {
      const catalog = campGameCatalog(snapshot, { fieldGuide: GUIDE });
      expect(catalog.creatures).toEqual([]);
      expect(catalog.settings).toEqual([]);
      expect(catalog.friends).toEqual([]);
      expect(catalog.campPieces).toEqual([]);
      expect(catalog.buddy).toBeNull();
    }
  });
});

describe("two crews", () => {
  it("gives each crew its own friends and pieces, and the first crew by default", () => {
    const first = campGameCatalog(book(), { fieldGuide: GUIDE });
    expect(first.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
    expect(first.campPieces.map((e) => e.id)).toEqual(["find_picnic_blanket", "shop_striped_awning"]);

    const second = campGameCatalog(book(), { fieldGuide: GUIDE, crewId: "crew-2" });
    expect(second.friends.map((e) => e.id)).toEqual(["duckling"]);
    expect(second.campPieces.map((e) => e.id)).toEqual(["shop_log_bench"]);
  });

  it("keeps stable ids, display names and art references for friends and pieces", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE });
    const bun = catalog.friends.find((e) => e.id === "bun");
    expect(bun?.name).toBe("Bun");
    expect(bun?.art).toContain("bun");
    const blanket = catalog.campPieces.find((e) => e.id === "find_picnic_blanket");
    expect(blanket?.name).toBe("Picnic blanket");
    expect(blanket?.art).toContain("find-picnic-blanket");
  });

  it("borrows nothing from another crew when the crew id is unknown", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE, crewId: "crew-gone" });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
    // Household finds still return.
    expect(catalog.creatures).toHaveLength(1);
    expect(catalog.settings).toHaveLength(1);
  });
});

describe("changed heroes and the buddy", () => {
  it("reads the selected hero's buddy in the selected crew's camp", () => {
    const aster = campGameCatalog(book(), { fieldGuide: GUIDE, heroId: "hero-aster" });
    expect(aster.buddy?.id).toBe("bun");

    const fern = campGameCatalog(book(), { fieldGuide: GUIDE, heroId: "hero-fern" });
    expect(fern.buddy?.id).toBe("mosshorn");

    const asterSecond = campGameCatalog(book(), { fieldGuide: GUIDE, heroId: "hero-aster", crewId: "crew-2" });
    expect(asterSecond.buddy?.id).toBe("duckling");
  });

  it("keeps the buddy in the friends list too", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE, heroId: "hero-aster" });
    expect(catalog.buddy?.id).toBe("bun");
    expect(catalog.friends.map((e) => e.id)).toContain("bun");
  });

  it("reads a stale buddy reference as no buddy", () => {
    const stale = book();
    stale.camp!.kits["hero-aster"]!.buddies[""] = "friend-gone";
    const catalog = campGameCatalog(stale, { fieldGuide: GUIDE, heroId: "hero-aster" });
    expect(catalog.buddy).toBeNull();
    // The crew's friends are untouched.
    expect(catalog.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
  });

  it("borrows nothing when the hero id is unknown", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: GUIDE, heroId: "hero-gone" });
    expect(catalog.buddy).toBeNull();
    expect(catalog.creatures).toHaveLength(1);
  });
});

describe("camp pieces", () => {
  it("lists only owned-and-placed pieces, each once, and drops unknown ids", () => {
    const snapshot = book();
    const first = snapshot.camp!.crews[0]!;
    // Owned but not placed: excluded. Placed at two spots: listed once.
    first.camp.owned = ["find_picnic_blanket", "shop_striped_awning", "shop_lantern_string", "piece-gone"];
    first.camp.placed = { friends_corner: "find_picnic_blanket", awning: "shop_striped_awning", lanterns: "find_picnic_blanket" };
    const catalog = campGameCatalog(snapshot, { fieldGuide: GUIDE });
    expect(catalog.campPieces.map((e) => e.id)).toEqual(["find_picnic_blanket", "shop_striped_awning"]);
  });

  it("reads an old save with no camp as empty, without throwing", () => {
    const old = book();
    delete (old as Partial<JournalResponse>).camp;
    const catalog = campGameCatalog(old, { fieldGuide: GUIDE });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
    expect(catalog.creatures).toHaveLength(1);
  });

  it("reads empty collections as empty", () => {
    const empty = book({
      camp: { crews: [], kits: {} },
      fieldGuide: {},
    });
    const catalog = campGameCatalog(empty, { fieldGuide: GUIDE });
    expect(catalog.creatures).toEqual([]);
    expect(catalog.settings).toEqual([]);
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
  });
});

describe("the source snapshot stays unchanged", () => {
  it("does not mutate the snapshot or the options", () => {
    const snapshot = book();
    const before = JSON.parse(JSON.stringify(snapshot)) as JournalResponse;
    const guideBefore = JSON.parse(JSON.stringify(GUIDE)) as FieldGuide;

    campGameCatalog(snapshot, { fieldGuide: GUIDE, heroId: "hero-aster", crewId: "crew-2" });
    campGameCatalog(snapshot, { fieldGuide: GUIDE });

    expect(snapshot).toEqual(before);
    expect(GUIDE).toEqual(guideBefore);
  });

  it("is deterministic: the same snapshot yields the same catalog", () => {
    const snapshot = book();
    const a = campGameCatalog(snapshot, { fieldGuide: GUIDE, heroId: "hero-fern" });
    const b = campGameCatalog(snapshot, { fieldGuide: GUIDE, heroId: "hero-fern" });
    expect(a).toEqual(b);
  });
});
