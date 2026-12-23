/**
 * The spoiler-safe catalog the camp games draw from (#802): household finds
 * against crew friends and the selected hero's buddy, locked entries and
 * stale references excluded, old saves tolerated, and the source snapshot
 * never mutated.
 */

import { describe, expect, it } from "vitest";
import type { CampView, FieldGuide, JournalCrewCamp, JournalFriend, JournalKit, JournalResponse, ResolvedCharacter } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const guide: FieldGuide = {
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
    },
    "biome.eastern_plains": {
      id: "biome.eastern_plains",
      category: "places",
      kind: "biome",
      title: "The Eastern Plains",
      art: "/assets/biomes/eastern_plains/portrait.webp",
    },
    "biome.frostfang_peaks": {
      id: "biome.frostfang_peaks",
      category: "places",
      kind: "biome",
      title: "The Frostfang Peaks",
    },
    "individual.pellam": {
      id: "individual.pellam",
      category: "folk",
      kind: "individual",
      title: "Pellam",
    },
  },
};

const hero = (id: string): ResolvedCharacter =>
  ({ id, name: id, species: "unicorn", tier: "fledgling", class: "songkeeper", appearance: { palette: "meadow", accent: "#7FD4C1" } }) as unknown as ResolvedCharacter;

const friend = (id: string, figure: string): JournalFriend => ({
  id,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  figure,
  reactions: [`${id} wiggles.`],
  source: "Met at the Ashspan Bridge",
});

const camp = (over: Partial<CampView> = {}): CampView => ({
  revision: 1,
  frameStage: 2,
  grownBy: [],
  dashCash: 0,
  owned: [],
  placed: {},
  friends: [],
  shopOpen: false,
  ...over,
});

const crew = (id: string | null, over: Partial<JournalCrewCamp> = {}): JournalCrewCamp => ({
  crew: id,
  name: id === null ? "The Otter Crew" : "The Fox Crew",
  camp: camp(),
  friends: [],
  sources: {},
  ...over,
});

const kit = (buddies: Record<string, string>): JournalKit => ({
  revision: 1,
  style: null,
  tent: null,
  color: null,
  slots: [null, null, null],
  unlocked: [],
  buddies,
});

/** Two crews, two heroes, and finds the household has actually made. */
const snapshot = (): Partial<JournalResponse> => ({
  heroes: [hero("hero-1"), hero("hero-2")],
  fieldGuide: {
    "creature.bone_crawler": { firstFoundBy: "player-1", foundAt: "2024-01-01T00:00:00.000Z" },
    "biome.eastern_plains": { firstFoundBy: "player-1", foundAt: "2024-01-01T00:00:00.000Z" },
    "individual.pellam": { firstFoundBy: "player-1", foundAt: "2024-01-01T00:00:00.000Z" },
  },
  finders: { "player-1": "Ash" },
  whereabouts: { chapterId: "gemfall-01", biome: "frostfang_peaks" },
  camp: {
    crews: [
      crew(null, {
        friends: [friend("bun", "cast/bun"), friend("duckling", "entities/duckling")],
        camp: camp({
          owned: ["shop_striped_awning", "find_picnic_blanket", "shop_gone"],
          placed: { awning: "shop_striped_awning", cookfire: "cookfire_pot", lanterns: "shop_striped_awning" },
        }),
      }),
      crew("crew-2", {
        friends: [friend("mosshorn", "entities/mosshorn")],
        camp: camp({ owned: ["shop_log_bench"], placed: { cookfire: "shop_log_bench" } }),
      }),
    ],
    kits: {
      "hero-1": kit({ "": "bun", "crew-2": "mosshorn" }),
      "hero-2": kit({ "": "duckling" }),
    },
  },
});

describe("household finds (creatures and settings)", () => {
  it("lists only the finds the snapshot holds, resolved in the guide, by category", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.creatures).toEqual([
      { id: "creature.bone_crawler", name: "Bone Crawler", art: "/assets/entities/bone_crawler/portrait.webp" },
    ]);
    expect(catalog.settings).toEqual([
      { id: "biome.eastern_plains", name: "The Eastern Plains", art: "/assets/biomes/eastern_plains/portrait.webp" },
    ]);
  });

  it("keeps an undiscovered creature and an unvisited place out, and never reads whereabouts", () => {
    // Cinder Wolf and the Frostfang Peaks are in the guide but not found; the
    // whereabouts names the Frostfang biome without it being found.
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).not.toContain("creature.cinder_wolf");
    expect(catalog.settings.map((e) => e.id)).not.toContain("biome.frostfang_peaks");
    expect(catalog.settings.map((e) => e.id)).not.toContain("frostfang_peaks");
  });

  it("drops a find the guide no longer names, and reads a missing guide as empty, never the full catalog", () => {
    const stale = snapshot();
    stale.fieldGuide = { ...stale.fieldGuide, "creature.renamed_away": { firstFoundBy: "player-1", foundAt: "2024-01-01T00:00:00.000Z" } };
    const catalog = campGameCatalog(stale, { fieldGuide: guide });
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);

    const noGuide = campGameCatalog(snapshot(), { fieldGuide: null });
    expect(noGuide.creatures).toEqual([]);
    expect(noGuide.settings).toEqual([]);
    const noFinds = campGameCatalog({ ...snapshot(), fieldGuide: undefined }, { fieldGuide: guide });
    expect(noFinds.creatures).toEqual([]);
    expect(noFinds.settings).toEqual([]);
  });

  it("gives a find with no guide art a null art", () => {
    const found = snapshot();
    found.fieldGuide = { "creature.cinder_wolf": { firstFoundBy: "player-1", foundAt: "2024-01-01T00:00:00.000Z" } };
    expect(campGameCatalog(found, { fieldGuide: guide }).creatures).toEqual([
      { id: "creature.cinder_wolf", name: "Cinder Wolf", art: null },
    ]);
  });
});

describe("the selected crew's friends and camp pieces", () => {
  it("reads the first crew for a null or omitted crewId, and the named crew for its id", () => {
    const first = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(first.friends.map((e) => e.id)).toEqual(["bun", "duckling"]);
    expect(first.campPieces.map((e) => e.id)).toEqual(["shop_striped_awning"]);

    const nullCrew = campGameCatalog(snapshot(), { crewId: null, fieldGuide: guide });
    expect(nullCrew.friends.map((e) => e.id)).toEqual(["bun", "duckling"]);

    const second = campGameCatalog(snapshot(), { crewId: "crew-2", fieldGuide: guide });
    expect(second.friends.map((e) => e.id)).toEqual(["mosshorn"]);
    expect(second.campPieces.map((e) => e.id)).toEqual(["shop_log_bench"]);
  });

  it("keeps stable ids, display names and art: the friend's figure slug, the piece's own painting", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    const bun = catalog.friends.find((e) => e.id === "bun")!;
    expect(bun.name).toBe("Bun");
    expect(bun.art).toContain("cast/bun");
    const duckling = catalog.friends.find((e) => e.id === "duckling")!;
    expect(duckling.art).toContain("entities/duckling");

    const awning = catalog.campPieces.find((e) => e.id === "shop_striped_awning")!;
    expect(awning.name).toBe("Striped awning");
    expect(awning.art).toBe("/assets/camp/pieces/shop-striped-awning.png");
  });

  it("excludes unowned placed pieces, owned-but-unplaced pieces, unknown ids, and collapses duplicates", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    const ids = catalog.campPieces.map((e) => e.id);
    // cookfire_pot is placed (the frame's default) but not owned; find_picnic_blanket
    // is owned but not placed; shop_gone is owned and placed but in no manifest.
    expect(ids).not.toContain("cookfire_pot");
    expect(ids).not.toContain("find_picnic_blanket");
    expect(ids).not.toContain("shop_gone");
    // shop_striped_awning stands at two hotspots and is owned once: one entry.
    expect(ids.filter((id) => id === "shop_striped_awning")).toHaveLength(1);
  });

  it("borrows nothing for an unknown crew: friends and pieces empty, household finds still there", () => {
    const catalog = campGameCatalog(snapshot(), { crewId: "crew-gone", fieldGuide: guide });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler"]);
  });
});

describe("the selected hero's buddy", () => {
  it("is the first hero's pick in the selected crew by default, and stays in friends", () => {
    const catalog = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(catalog.buddy).toEqual({ id: "bun", name: "Bun", art: "/assets/cast/bun/assembled.png" });
    expect(catalog.friends.map((e) => e.id)).toContain("bun");
  });

  it("follows a changed hero and a changed crew", () => {
    const otherHero = campGameCatalog(snapshot(), { heroId: "hero-2", fieldGuide: guide });
    expect(otherHero.buddy?.id).toBe("duckling");

    const otherCrew = campGameCatalog(snapshot(), { crewId: "crew-2", fieldGuide: guide });
    expect(otherCrew.buddy?.id).toBe("mosshorn");

    // hero-2 has no buddy in crew-2: null, not hero-1's mosshorn.
    const neither = campGameCatalog(snapshot(), { heroId: "hero-2", crewId: "crew-2", fieldGuide: guide });
    expect(neither.buddy).toBeNull();
  });

  it("reads a buddy that left the crew, an unknown hero and a missing kit as null", () => {
    const left = snapshot();
    left.camp!.kits["hero-1"] = kit({ "": "quay_gull" }); // not one of the crew's friends
    expect(campGameCatalog(left, { fieldGuide: guide }).buddy).toBeNull();

    expect(campGameCatalog(snapshot(), { heroId: "hero-gone", fieldGuide: guide }).buddy).toBeNull();

    const noKit = snapshot();
    delete noKit.camp!.kits["hero-1"];
    expect(campGameCatalog(noKit, { fieldGuide: guide }).buddy).toBeNull();
  });
});

describe("old saves and empty collections", () => {
  it("tolerates a null snapshot, a save with no camp, and empty collections without throwing", () => {
    expect(campGameCatalog(null, { fieldGuide: guide })).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      buddy: null,
    });
    expect(campGameCatalog(undefined)).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], buddy: null });

    const old = campGameCatalog({ heroes: [hero("hero-1")], fieldGuide: {}, finders: {}, whereabouts: null }, { fieldGuide: guide });
    expect(old).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], buddy: null });

    const empty = snapshot();
    empty.camp = { crews: [], kits: {} };
    expect(campGameCatalog(empty, { fieldGuide: guide })).toEqual({
      creatures: [{ id: "creature.bone_crawler", name: "Bone Crawler", art: "/assets/entities/bone_crawler/portrait.webp" }],
      settings: [{ id: "biome.eastern_plains", name: "The Eastern Plains", art: "/assets/biomes/eastern_plains/portrait.webp" }],
      friends: [],
      campPieces: [],
      buddy: null,
    });
  });

  it("never substitutes the full content catalog for a missing collection", () => {
    // A crew with no friends and no pieces reads empty, not as every friend
    // and piece in content.
    const bare = snapshot();
    bare.camp = { crews: [crew(null)], kits: {} };
    const catalog = campGameCatalog(bare, { fieldGuide: guide });
    expect(catalog.friends).toEqual([]);
    expect(catalog.campPieces).toEqual([]);
    expect(catalog.buddy).toBeNull();
  });
});

describe("the source snapshot", () => {
  it("stays unchanged, whatever the options select", () => {
    const before = snapshot();
    const frozen = JSON.stringify(before);
    const deepFreeze = (value: unknown): void => {
      if (value && typeof value === "object") {
        Object.freeze(value);
        for (const child of Object.values(value)) deepFreeze(child);
      }
    };
    deepFreeze(before);

    campGameCatalog(before, { fieldGuide: guide });
    campGameCatalog(before, { heroId: "hero-2", crewId: "crew-2", fieldGuide: guide });
    campGameCatalog(before, { heroId: "hero-gone", crewId: "crew-gone", fieldGuide: null });

    expect(JSON.stringify(before)).toBe(frozen);
  });
});
