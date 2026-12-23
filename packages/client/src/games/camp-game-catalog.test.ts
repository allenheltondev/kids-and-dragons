import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog, type Entry } from "./camp-game-catalog";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const guide = {
  version: 1,
  entries: {
    "creature.bone_crawler": {
      id: "creature.bone_crawler",
      category: "creatures",
      kind: "creature",
      title: "Bone Crawler",
      art: "/assets/entities/bone_crawler/portrait.webp",
    },
    "creature.cinder_wolf": {
      id: "creature.cinder_wolf",
      category: "creatures",
      kind: "creature",
      title: "Cinder Wolf",
      art: "/assets/entities/cinder_wolf/portrait.webp",
    },
    "creature.cloud_whale": {
      id: "creature.cloud_whale",
      category: "creatures",
      kind: "creature",
      title: "Cloud Whale",
      // no art: the entry exists but has no picture yet
    },
    "biome.eastern_plains": {
      id: "biome.eastern_plains",
      category: "places",
      kind: "biome",
      title: "The Eastern Plains",
      art: "/assets/biomes/eastern_plains/portrait.webp",
    },
    "biome.enchanted_woods": {
      id: "biome.enchanted_woods",
      category: "places",
      kind: "biome",
      title: "The Enchanted Woods",
      art: "/assets/biomes/enchanted_woods/portrait.webp",
    },
    // A peoples entry: discovered, but not a creature or a place.
    "character.otterfolk": {
      id: "character.otterfolk",
      category: "peoples",
      kind: "species",
      title: "Otterfolk",
    },
  },
} as unknown as FieldGuide;

const find = (by = "p_1") => ({ firstFoundBy: by, foundAt: "2026-01-01T00:00:00Z" });

const hero = (id: string, name: string) => ({ id, name }) as JournalResponse["heroes"][number];

function crewCamp(
  crew: string | null,
  name: string,
  friends: { id: string; name: string; figure: string }[],
  owned: string[],
  placed: Record<string, string>,
) {
  return {
    crew,
    name,
    camp: {
      revision: 1,
      frameStage: 2,
      grownBy: [],
      dashCash: 0,
      owned,
      placed,
      friends: friends.map((f) => f.id),
      shopOpen: false,
    },
    friends: friends.map((f) => ({ ...f, reactions: [], source: "Met on an adventure" })),
    sources: {},
  };
}

const BUN = { id: "bun", name: "Bun", figure: "cast/bun" };
const MOSSHORN = { id: "mosshorn", name: "Mosshorn", figure: "entities/mosshorn" };
const DUCKLING = { id: "duckling", name: "Duckling", figure: "cast/duckling" };

function snapshot(overrides: Partial<JournalResponse> = {}): JournalResponse {
  return {
    heroes: [hero("h_1", "Juniper"), hero("h_2", "Pellam")],
    fieldGuide: {
      "creature.bone_crawler": find(),
      "biome.eastern_plains": find(),
    },
    finders: { p_1: "Juniper" },
    whereabouts: { chapterId: "gemfall-01", biome: "eastern_plains" },
    camp: {
      crews: [
        crewCamp(null, "The Otter Crew", [BUN, MOSSHORN], ["find_picnic_blanket", "kept_crew_banner"], { friends_corner: "find_picnic_blanket", banner_pole: "kept_crew_banner" }),
        crewCamp("cw_2", "The Fox Crew", [DUCKLING], ["find_wagon_lantern"], { lanterns: "find_wagon_lantern" }),
      ],
      kits: {
        h_1: { revision: 1, style: null, tent: null, color: null, slots: [null], unlocked: [], buddies: { "": "bun", cw_2: "duckling" } },
        h_2: { revision: 1, style: null, tent: null, color: null, slots: [null], unlocked: [], buddies: { "": "mosshorn" } },
      },
    },
    ...overrides,
  } as JournalResponse;
}

// ---------------------------------------------------------------------------
// Household finds: creatures and settings
// ---------------------------------------------------------------------------

describe("household finds (creatures and settings)", () => {
  it("lists only discovered entries that resolve in the guide, by category", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
    expect(catalog.creatures[0]).toEqual({
      id: "creature.bone_crawler",
      name: "Bone Crawler",
      art: "/assets/entities/bone_crawler/portrait.webp",
    });
    expect(catalog.settings.map((e) => e.id)).toEqual(["biome.eastern_plains"]);
    expect(catalog.settings[0]!.name).toBe("The Eastern Plains");
  });

  it("never shows an undiscovered creature, even when the guide carries it", () => {
    // cloud_whale is in the guide content but not in snapshot.fieldGuide.
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).not.toContain("creature.cloud_whale");
    expect(catalog.settings.map((e) => e.id)).not.toContain("biome.enchanted_woods");
  });

  it("drops a discovered id the guide no longer carries, rather than naming it from elsewhere", () => {
    const book = snapshot({
      fieldGuide: { "creature.retired_beast": find(), "creature.bone_crawler": find() },
    });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
  });

  it("keeps a discovered entry whose guide entry has no art, with art null", () => {
    const book = snapshot({ fieldGuide: { "creature.cloud_whale": find() } });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.creatures).toEqual([{ id: "creature.cloud_whale", name: "Cloud Whale", art: null }]);
  });

  it("ignores discovered entries in other categories (peoples, classes, folk, factions)", () => {
    const book = snapshot({ fieldGuide: { "character.otterfolk": find() } });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.creatures).toEqual([]);
    expect(catalog.settings).toEqual([]);
  });

  it("returns no finds when the guide content is missing, and never substitutes the full catalog", () => {
    const catalog = campGameCatalog(snapshot(), {});
    expect(catalog.creatures).toEqual([]);
    expect(catalog.settings).toEqual([]);
    const nullGuide = campGameCatalog(snapshot(), { fieldGuide: null });
    expect(nullGuide.creatures).toEqual([]);
    expect(nullGuide.settings).toEqual([]);
  });

  it("does not read whereabouts into the catalog: a stale biome adds no setting", () => {
    // whereabouts names enchanted_woods, which the household has not visited.
    const book = snapshot({
      fieldGuide: {},
      whereabouts: { chapterId: "gemfall-02", biome: "enchanted_woods" },
    });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.settings).toEqual([]);
    expect(catalog.creatures).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Crews: friends and camp pieces
// ---------------------------------------------------------------------------

describe("the selected crew's friends and camp pieces", () => {
  it("reads the first crew when crewId is null or omitted", () => {
    const omitted = campGameCatalog(snapshot(), { fieldGuide: guide });
    const explicit = campGameCatalog(snapshot(), { fieldGuide: guide, crewId: null });
    for (const catalog of [omitted, explicit]) {
      expect(catalog.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
      expect(catalog.campPieces.map((e) => e.id)).toEqual(["find_picnic_blanket", "kept_crew_banner"]);
    }
  });

  it("keeps friend ids, names and figure art stable", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    const bun = catalog.friends.find((e) => e.id === "bun")!;
    expect(bun.name).toBe("Bun");
    expect(bun.art).toContain("bun");
    const mosshorn = catalog.friends.find((e) => e.id === "mosshorn")!;
    expect(mosshorn.art).toContain("mosshorn");
  });

  it("reads a second crew's own friends and pieces, and not the first crew's", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide, crewId: "cw_2" });
    expect(catalog.friends.map((e) => e.id)).toEqual(["duckling"]);
    expect(catalog.campPieces.map((e) => e.id)).toEqual(["find_wagon_lantern"]);
    expect(catalog.friends.map((e) => e.id)).not.toContain("bun");
    expect(catalog.campPieces.map((e) => e.id)).not.toContain("find_picnic_blanket");
  });

  it("borrows nothing from another crew when the crewId is unknown", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide, crewId: "cw_missing" });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
    // Household finds still return: they are not the crew's to withhold.
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
  });

  it("lists only owned-and-placed pieces: owned but unplaced pieces stay out", () => {
    const book = snapshot();
    const first = book.camp!.crews[0]!;
    first.camp.owned = ["find_picnic_blanket", "find_wagon_lantern", "kept_crew_banner"];
    first.camp.placed = { friends_corner: "find_picnic_blanket" };
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.campPieces.map((e) => e.id)).toEqual(["find_picnic_blanket"]);
  });

  it("collapses a piece placed at two hotspots to one entry", () => {
    const book = snapshot();
    const first = book.camp!.crews[0]!;
    first.camp.owned = ["find_picnic_blanket"];
    first.camp.placed = { friends_corner: "find_picnic_blanket", cookfire: "find_picnic_blanket" };
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.campPieces.map((e) => e.id)).toEqual(["find_picnic_blanket"]);
  });

  it("gives each piece a display name and its manifest art", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    const blanket = catalog.campPieces.find((e) => e.id === "find_picnic_blanket")!;
    expect(blanket.name).toBe("Picnic blanket");
    expect(blanket.art).toContain("find-picnic-blanket");
    const banner = catalog.campPieces.find((e) => e.id === "kept_crew_banner")!;
    expect(banner.name).toBe("Crew banner");
    expect(banner.art).toContain("crew-banner");
  });
});

// ---------------------------------------------------------------------------
// The buddy
// ---------------------------------------------------------------------------

describe("the selected hero's buddy", () => {
  it("reads the first hero's buddy in the first crew when both are omitted", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.buddy).toEqual({ id: "bun", name: "Bun", art: expect.stringContaining("bun") });
  });

  it("follows the hero: a changed hero reads her own buddy", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide, heroId: "h_2" });
    expect(catalog.buddy?.id).toBe("mosshorn");
  });

  it("follows the crew: the same hero has a different buddy per crew", () => {
    const first = campGameCatalog(snapshot(), { fieldGuide: guide, heroId: "h_1" });
    expect(first.buddy?.id).toBe("bun");
    const second = campGameCatalog(snapshot(), { fieldGuide: guide, heroId: "h_1", crewId: "cw_2" });
    expect(second.buddy?.id).toBe("duckling");
  });

  it("keeps the buddy in the friends list too", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.friends.map((e) => e.id)).toContain(catalog.buddy!.id);
  });

  it("reads null when the buddy is no longer one of the crew's friends (stale reference)", () => {
    const book = snapshot();
    // h_2's buddy in the first crew was mosshorn, but mosshorn has left the crew.
    book.camp!.crews[0]!.friends = [BUN].map((f) => ({ ...f, reactions: [], source: "Met on an adventure" }));
    book.camp!.crews[0]!.camp.friends = ["bun"];
    const catalog = campGameCatalog(book, { fieldGuide: guide, heroId: "h_2" });
    expect(catalog.buddy).toBeNull();
  });

  it("reads null for an unknown hero, and still returns the household finds", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide, heroId: "h_missing" });
    expect(catalog.buddy).toBeNull();
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
    // The crew's friends and pieces are the crew's, not the hero's: they remain.
    expect(catalog.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
  });

  it("reads null when the hero has no kit, or no buddy in this crew", () => {
    const noKit = snapshot();
    delete noKit.camp!.kits["h_1"];
    expect(campGameCatalog(noKit, { fieldGuide: guide, heroId: "h_1" }).buddy).toBeNull();

    const noBuddy = snapshot();
    noBuddy.camp!.kits["h_1"]!.buddies = {};
    expect(campGameCatalog(noBuddy, { fieldGuide: guide, heroId: "h_1" }).buddy).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Old saves, empty collections, missing references
// ---------------------------------------------------------------------------

describe("old saves and empty collections", () => {
  it("takes a null or undefined snapshot without throwing", () => {
    for (const book of [null, undefined]) {
      const catalog = campGameCatalog(book, { fieldGuide: guide });
      expect(catalog).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], buddy: null });
    }
  });

  it("takes an old save with no camp: finds return, crew buckets are empty", () => {
    const book = snapshot();
    delete book.camp;
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
  });

  it("takes a camp with no crews and no kits", () => {
    const book = snapshot({ camp: { crews: [], kits: {} } });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
  });

  it("takes empty fieldGuide and heroes collections", () => {
    const book = snapshot({ fieldGuide: {}, heroes: [] });
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.creatures).toEqual([]);
    expect(catalog.settings).toEqual([]);
    expect(catalog.buddy).toBeNull();
  });

  it("takes a crew whose camp view is missing owned or placed", () => {
    const book = snapshot();
    const first = book.camp!.crews[0]!;
    first.camp.owned = undefined as unknown as string[];
    first.camp.placed = undefined as unknown as Record<string, string>;
    const catalog = campGameCatalog(book, { fieldGuide: guide });
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
  });

  it("never throws on a partially-filled snapshot", () => {
    const partial = { heroes: [hero("h_1", "Juniper")] } as Partial<JournalResponse>;
    expect(() => campGameCatalog(partial, { fieldGuide: guide })).not.toThrow();
    expect(() => campGameCatalog({}, { fieldGuide: guide })).not.toThrow();
    expect(() => campGameCatalog(snapshot(), {})).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Purity
// ---------------------------------------------------------------------------

describe("purity", () => {
  it("does not mutate the snapshot or the options", () => {
    const book = snapshot();
    const before = JSON.stringify(book);
    const options = { fieldGuide: guide, heroId: "h_1", crewId: null as string | null };
    const optionsBefore = JSON.stringify(options);
    campGameCatalog(book, options);
    expect(JSON.stringify(book)).toBe(before);
    expect(JSON.stringify(options)).toBe(optionsBefore);
  });

  it("is deterministic: the same inputs give the same output", () => {
    const book = snapshot();
    const a = campGameCatalog(book, { fieldGuide: guide });
    const b = campGameCatalog(book, { fieldGuide: guide });
    expect(a).toEqual(b);
  });

  it("does not share entry objects between calls", () => {
    const book = snapshot();
    const a = campGameCatalog(book, { fieldGuide: guide });
    const b = campGameCatalog(book, { fieldGuide: guide });
    expect(a.creatures[0]).not.toBe(b.creatures[0]);
    expect(a.friends[0]).not.toBe(b.friends[0]);
  });
});
