import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

// --- Fixtures ---------------------------------------------------------------------------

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
    "creature.moss_hare": {
      id: "creature.moss_hare",
      category: "creatures",
      kind: "creature",
      title: "Moss Hare",
      art: "/assets/entities/moss_hare/portrait.webp",
    },
    "creature.never_found": {
      id: "creature.never_found",
      category: "creatures",
      kind: "creature",
      title: "Never Found",
      art: "/assets/entities/never_found/portrait.webp",
    },
    "biome.eastern_plains": {
      id: "biome.eastern_plains",
      category: "places",
      kind: "biome",
      title: "The Eastern Plains",
      art: "/assets/biomes/eastern_plains/portrait.webp",
    },
    "biome.ashen_wood": {
      id: "biome.ashen_wood",
      category: "places",
      kind: "biome",
      title: "The Ashen Wood",
    },
    "npc.skupper": {
      id: "npc.skupper",
      category: "folk",
      kind: "individual",
      title: "Skupper",
    },
  },
};

const find = (firstFoundBy: string) => ({ firstFoundBy, foundAt: "2026-01-01T00:00:00.000Z" });

function makeSnapshot(overrides: Record<string, unknown> = {}): JournalResponse {
  return {
    heroes: [
      { id: "hero-1", name: "Wren" },
      { id: "hero-2", name: "Bram" },
    ],
    fieldGuide: {
      "creature.bone_crawler": find("p1"),
      "creature.moss_hare": find("p1"),
      "biome.eastern_plains": find("p2"),
      "biome.ashen_wood": find("p2"),
      "npc.skupper": find("p1"),
      // A stale reference: found once, but no longer in the guide content.
      "creature.removed_thing": find("p1"),
    },
    finders: { p1: "Wren", p2: "Bram" },
    whereabouts: { chapterId: "ch-1", biome: "eastern_plains" },
    camp: {
      crews: [
        {
          crew: null,
          name: "The Otter Crew",
          camp: {
            revision: 1,
            frameStage: 2,
            grownBy: [],
            dashCash: 0,
            owned: ["cookfire_pot", "kept_crew_banner", "find_picnic_blanket", "find_wagon_lantern"],
            placed: { cookfire: "cookfire_pot", banner_pole: "kept_crew_banner", awning: "find_picnic_blanket" },
            friends: ["bun", "mosshorn"],
            shopOpen: false,
          },
          friends: [
            { id: "bun", name: "Bun", figure: "cast/bun", reactions: [], source: "Met at the meadow" },
            { id: "mosshorn", name: "Mosshorn", figure: "entities/mosshorn", reactions: [], source: "Met at the bridge" },
          ],
          sources: {},
        },
        {
          crew: "crew-2",
          name: "The Fox Crew",
          camp: {
            revision: 1,
            frameStage: 1,
            grownBy: [],
            dashCash: 0,
            owned: ["cookfire_pot", "find_noodle_awning"],
            placed: { cookfire: "cookfire_pot", awning: "find_noodle_awning" },
            friends: ["duckling"],
            shopOpen: false,
          },
          friends: [
            { id: "duckling", name: "Duckling", figure: "entities/duckling", reactions: [], source: "Met at the river" },
          ],
          sources: {},
        },
      ],
      kits: {
        "hero-1": {
          revision: 1,
          style: "quilted",
          tent: null,
          color: null,
          slots: [null, null],
          unlocked: [],
          buddies: { "": "bun", "crew-2": "duckling" },
        },
        "hero-2": {
          revision: 1,
          style: "plain",
          tent: null,
          color: null,
          slots: [null, null],
          unlocked: [],
          buddies: { "": "mosshorn" },
        },
      },
    },
    ...overrides,
  } as unknown as JournalResponse;
}

// --- Tests ------------------------------------------------------------------------------

describe("campGameCatalog", () => {
  it("returns empty buckets for a null or undefined snapshot", () => {
    expect(campGameCatalog(null, { fieldGuide: guide })).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      buddy: null,
    });
    expect(campGameCatalog(undefined, { fieldGuide: guide })).toEqual({
      creatures: [],
      settings: [],
      friends: [],
      campPieces: [],
      buddy: null,
    });
  });

  it("lists household finds as creatures and settings, resolving names and art from the guide", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide });
    expect(result.creatures.map((e) => e.id)).toEqual(["creature.bone_crawler", "creature.moss_hare"]);
    expect(result.creatures[0]).toEqual({
      id: "creature.bone_crawler",
      name: "Bone Crawler",
      art: "/assets/entities/bone_crawler/portrait.webp",
    });
    expect(result.settings.map((e) => e.id)).toEqual(["biome.eastern_plains", "biome.ashen_wood"]);
    expect(result.settings[0]?.name).toBe("The Eastern Plains");
    // A place with no art gets null, not a substitute.
    expect(result.settings[1]?.art).toBeNull();
    // Folk are neither creatures nor settings.
    expect(result.creatures.some((e) => e.id === "npc.skupper")).toBe(false);
    expect(result.settings.some((e) => e.id === "npc.skupper")).toBe(false);
  });

  it("never shows an undiscovered creature, even when the guide content has it", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide });
    // "creature.never_found" is in the guide content but not in the snapshot's finds.
    expect(result.creatures.some((e) => e.id === "creature.never_found")).toBe(false);
  });

  it("drops stale field guide references that no longer resolve in the guide content", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide });
    // "creature.removed_thing" is in the snapshot's finds but not in the guide.
    expect(result.creatures.some((e) => e.id === "creature.removed_thing")).toBe(false);
    expect(result.settings.some((e) => e.id === "creature.removed_thing")).toBe(false);
  });

  it("never substitutes the full content catalog when the guide option is missing", () => {
    const result = campGameCatalog(makeSnapshot(), {});
    expect(result.creatures).toEqual([]);
    expect(result.settings).toEqual([]);
  });

  it("reads the first crew when crewId is null or omitted", () => {
    const snapshot = makeSnapshot();
    const byNull = campGameCatalog(snapshot, { fieldGuide: guide, crewId: null });
    const byOmitted = campGameCatalog(snapshot, { fieldGuide: guide });
    expect(byNull.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
    expect(byOmitted.friends.map((e) => e.id)).toEqual(["bun", "mosshorn"]);
    expect(byNull.friends[0]).toEqual({ id: "bun", name: "Bun", art: "cast/bun" });
  });

  it("reads a named crew's friends and pieces, not the first crew's", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide, crewId: "crew-2" });
    expect(result.friends.map((e) => e.id)).toEqual(["duckling"]);
    expect(result.friends[0]).toEqual({ id: "duckling", name: "Duckling", art: "entities/duckling" });
    expect(result.campPieces.map((e) => e.id)).toEqual(["cookfire_pot", "find_noodle_awning"]);
  });

  it("gives an unknown crew empty friends and pieces, but keeps household finds", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide, crewId: "no-such-crew" });
    expect(result.friends).toEqual([]);
    expect(result.campPieces).toEqual([]);
    expect(result.buddy).toBeNull();
    // Household finds are not crew-scoped; they still return.
    expect(result.creatures.length).toBeGreaterThan(0);
    expect(result.settings.length).toBeGreaterThan(0);
  });

  it("lists only owned-and-placed camp pieces, collapsing duplicates and dropping the rest", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide });
    // First crew owns 4 pieces but only 3 are placed; "find_wagon_lantern" is owned but waiting.
    expect(result.campPieces.map((e) => e.id)).toEqual(["cookfire_pot", "kept_crew_banner", "find_picnic_blanket"]);
    expect(result.campPieces.some((e) => e.id === "find_wagon_lantern")).toBe(false);
    // Names come from the shared label rule; art identifies the piece.
    expect(result.campPieces[0]).toEqual({ id: "cookfire_pot", name: "Cookfire pot", art: "cookfire_pot" });
  });

  it("collapses duplicate placed pieces to one entry", () => {
    const snapshot = makeSnapshot();
    const crew = snapshot.camp?.crews[0];
    if (!crew) throw new Error("fixture must have a first crew");
    crew.camp.placed = { cookfire: "cookfire_pot", awning: "cookfire_pot", banner_pole: "kept_crew_banner" };
    const result = campGameCatalog(snapshot, { fieldGuide: guide });
    expect(result.campPieces.map((e) => e.id)).toEqual(["cookfire_pot", "kept_crew_banner"]);
  });

  it("reads the selected hero's buddy in the selected crew's camp", () => {
    const snapshot = makeSnapshot();
    // hero-1's buddy in the first crew ("") is "bun".
    const first = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    expect(first.buddy).toEqual({ id: "bun", name: "Bun", art: "cast/bun" });
    // hero-1's buddy in crew-2 is "duckling".
    const second = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1", crewId: "crew-2" });
    expect(second.buddy).toEqual({ id: "duckling", name: "Duckling", art: "entities/duckling" });
    // The buddy also remains in friends.
    expect(second.friends.some((e) => e.id === "duckling")).toBe(true);
  });

  it("changes the buddy when the hero changes", () => {
    const snapshot = makeSnapshot();
    const asHero1 = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    const asHero2 = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-2" });
    expect(asHero1.buddy?.id).toBe("bun");
    expect(asHero2.buddy?.id).toBe("mosshorn");
  });

  it("defaults to the first hero when heroId is omitted", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide });
    expect(result.buddy?.id).toBe("bun");
  });

  it("returns a null buddy for an unknown hero, borrowing nothing from another", () => {
    const result = campGameCatalog(makeSnapshot(), { fieldGuide: guide, heroId: "no-such-hero" });
    expect(result.buddy).toBeNull();
    // Friends and pieces are crew-scoped, not hero-scoped; they still return.
    expect(result.friends.length).toBeGreaterThan(0);
  });

  it("returns a null buddy when the buddy is no longer one of the crew's friends", () => {
    const snapshot = makeSnapshot();
    // Point hero-1's first-crew buddy at a friend the crew does not have.
    const kit = snapshot.camp?.kits["hero-1"];
    if (!kit) throw new Error("fixture must have hero-1's kit");
    kit.buddies[""] = "gone_friend";
    const result = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    expect(result.buddy).toBeNull();
  });

  it("tolerates an old save with no camp", () => {
    const snapshot = makeSnapshot() as Partial<JournalResponse>;
    delete snapshot.camp;
    const result = campGameCatalog(snapshot, { fieldGuide: guide });
    expect(result.friends).toEqual([]);
    expect(result.campPieces).toEqual([]);
    expect(result.buddy).toBeNull();
    // Household finds still return.
    expect(result.creatures.length).toBeGreaterThan(0);
  });

  it("tolerates empty collections throughout", () => {
    const snapshot = makeSnapshot({
      fieldGuide: {},
      camp: { crews: [], kits: {} },
    });
    const result = campGameCatalog(snapshot, { fieldGuide: guide });
    expect(result).toEqual({ creatures: [], settings: [], friends: [], campPieces: [], buddy: null });
  });

  it("tolerates a crew with empty friends and no placed pieces", () => {
    const snapshot = makeSnapshot();
    const crew = snapshot.camp?.crews[0];
    if (!crew) throw new Error("fixture must have a first crew");
    crew.friends = [];
    crew.camp.owned = [];
    crew.camp.placed = {};
    const result = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    expect(result.friends).toEqual([]);
    expect(result.campPieces).toEqual([]);
    expect(result.buddy).toBeNull();
  });

  it("does not mutate the source snapshot", () => {
    const snapshot = makeSnapshot();
    const before = JSON.parse(JSON.stringify(snapshot));
    campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1", crewId: "crew-2" });
    campGameCatalog(snapshot, { fieldGuide: guide });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(before);
  });

  it("is deterministic: the same inputs give the same catalog", () => {
    const snapshot = makeSnapshot();
    const a = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    const b = campGameCatalog(snapshot, { fieldGuide: guide, heroId: "hero-1" });
    expect(a).toEqual(b);
  });
});
