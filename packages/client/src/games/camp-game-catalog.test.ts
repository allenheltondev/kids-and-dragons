/**
 * The spoiler-safe Camp Games catalog (#802): eligibility comes from the saved
 * adventure book alone. Two crews, changed heroes, a stale save and an
 * undiscovered creature, with the snapshot asserted unchanged.
 */

import { describe, expect, it } from "vitest";
import type { FieldGuide, ItemCatalog, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const guide: FieldGuide = {
  version: 1,
  entries: {
    "creature.mosshorn": { id: "creature.mosshorn", category: "creatures", kind: "creature", title: "Mosshorn", art: "/assets/entities/mosshorn/assembled.png" },
    "creature.secret": { id: "creature.secret", category: "creatures", kind: "creature", title: "Never Met", art: "/assets/entities/secret/assembled.png" },
    "individual.keeper": { id: "individual.keeper", category: "folk", kind: "individual", title: "The Keeper", art: "/assets/cast/keeper/assembled.png" },
    "place.ashspan": { id: "place.ashspan", category: "places", kind: "location", title: "Ashspan Bridge", art: "/assets/places/ashspan.png" },
    "place.unvisited": { id: "place.unvisited", category: "places", kind: "location", title: "Far Away", art: "/assets/places/far.png" },
  },
};

const items: ItemCatalog = {
  rope: { kind: "trinket", name: "Rope", text: "", icon: "rope" },
  lantern: { kind: "trinket", name: "Lantern", text: "", icon: "lantern" },
  uncarried: { kind: "trinket", name: "Uncarried", text: "", icon: "gem" },
} as ItemCatalog;

const friend = (id: string, name: string) => ({ id, name, figure: `entities/${id}`, reactions: [], source: "Met somewhere" });

function book(): JournalResponse {
  return {
    heroes: [
      { id: "hero-a", name: "Ada", inventory: [{ itemId: "rope", kind: "trinket" }, { itemId: "gone-item", kind: "trinket" }] },
      { id: "hero-b", name: "Bo", inventory: [{ itemId: "lantern", kind: "trinket" }] },
    ],
    fieldGuide: {
      "creature.mosshorn": { firstFoundBy: "p1", foundAt: "2026-01-02T00:00:00Z" },
      "individual.keeper": { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" },
      "place.ashspan": { firstFoundBy: "p1", foundAt: "2026-01-03T00:00:00Z" },
      "creature.removed": { firstFoundBy: "p1", foundAt: "2026-01-04T00:00:00Z" },
    },
    finders: {},
    whereabouts: { chapterId: "gemfall-01", biome: "enchanted_woods" },
    camp: {
      crews: [
        {
          crew: null,
          name: "The Otter Crew",
          camp: { revision: 1, frameStage: 2, grownBy: ["gemfall"], dashCash: 0, owned: ["shop_striped_awning", "find_wagon_lantern", "piece_removed"], placed: { awning: "shop_striped_awning" }, friends: ["pip", "fern"], shopOpen: true },
          friends: [friend("pip", "Pip"), friend("fern", "Fern")],
          sources: {},
        },
        {
          crew: "crew-2",
          name: "The Fox Crew",
          camp: { revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned: ["find_picnic_blanket"], placed: {}, friends: ["sol"], shopOpen: false },
          friends: [friend("sol", "Sol")],
          sources: {},
        },
      ],
      kits: {
        "hero-a": { revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies: { "": "fern", "crew-2": "sol" } },
        "hero-b": { revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies: { "": "pip" } },
      },
    },
  } as unknown as JournalResponse;
}

describe("campGameCatalog (#802)", () => {
  it("keeps household finds, crew friends and the hero's buddy distinct, with ids, names and art", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: guide, items });
    expect(catalog.heroId).toBe("hero-a");
    expect(catalog.crewId).toBeNull();
    expect(catalog.creatures).toEqual([
      { id: "creature.mosshorn", kind: "creature", name: "Mosshorn", art: "/assets/entities/mosshorn/assembled.png", source: "household" },
    ]);
    expect(catalog.characters.map((e) => e.id)).toEqual(["individual.keeper"]);
    expect(catalog.settings.map((e) => e.id)).toEqual(["place.ashspan"]);
    expect(catalog.friends.map((f) => [f.id, f.source, f.isBuddy])).toEqual([
      ["pip", "crew", false],
      ["fern", "crew", true],
    ]);
    expect(catalog.buddy?.id).toBe("fern");
    expect(catalog.items.map((e) => e.id)).toEqual(["rope"]); // unknown carried item dropped
    // Owned-but-unplaced is not visible; placed, frame pieces and the trophy are.
    const pieces = new Map(catalog.campPieces.map((p) => [p.id, p]));
    expect(pieces.get("shop_striped_awning")).toMatchObject({ name: "Striped awning", visible: true, placedAt: "awning" });
    expect(pieces.get("find_wagon_lantern")?.visible).toBe(false);
    expect(pieces.has("piece_removed")).toBe(false);
    expect(catalog.visibleCampPieces.map((p) => p.id)).toContain("trophy_gemfall");
    expect(catalog.visibleCampPieces.every((p) => p.visible)).toBe(true);
  });

  it("never shows an undiscovered creature or unvisited place from the full content catalog", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: guide, items });
    const every = [...catalog.creatures, ...catalog.characters, ...catalog.settings, ...catalog.pictures];
    expect(every.map((e) => e.id)).not.toContain("creature.secret");
    expect(every.map((e) => e.id)).not.toContain("place.unvisited");
    expect(every.map((e) => e.name)).not.toContain("Never Met");
    expect(catalog.items.map((e) => e.id)).not.toContain("uncarried");
  });

  it("reads the second crew's friends and pieces, not the first crew's", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: guide, items, crewId: "crew-2" });
    expect(catalog.crewName).toBe("The Fox Crew");
    expect(catalog.friends.map((f) => f.id)).toEqual(["sol"]);
    expect(catalog.buddy?.id).toBe("sol"); // hero-a's buddy in that crew
    expect(catalog.campPieces.map((p) => p.id)).toContain("find_picnic_blanket");
    expect(catalog.campPieces.map((p) => p.id)).not.toContain("shop_striped_awning");
    // Household finds are the household's, whichever crew is open.
    expect(catalog.creatures.map((e) => e.id)).toEqual(["creature.mosshorn"]);
  });

  it("changes buddy and bag with the selected hero", () => {
    const catalog = campGameCatalog(book(), { fieldGuide: guide, items, heroId: "hero-b" });
    expect(catalog.buddy?.id).toBe("pip");
    expect(catalog.items.map((e) => e.id)).toEqual(["lantern"]);
  });

  it("tolerates a stale save: no camp, no guide content, stale hero/crew/buddy, empty collections", () => {
    const stale = { heroes: [], fieldGuide: {}, finders: {}, whereabouts: null } as unknown as JournalResponse;
    expect(campGameCatalog(stale, { fieldGuide: guide, items })).toMatchObject({
      heroId: null, buddy: null, creatures: [], friends: [], campPieces: [], pictures: [],
    });
    expect(campGameCatalog(null)).toMatchObject({ heroId: null, creatures: [], pictures: [] });
    expect(campGameCatalog(undefined, { heroId: "gone", crewId: "gone" })).toMatchObject({ heroId: null, crewName: null });

    const snapshot = book();
    // Asked-for hero/crew the snapshot does not hold: none, never a substitute.
    expect(campGameCatalog(snapshot, { fieldGuide: guide, heroId: "gone" }).buddy).toBeNull();
    expect(campGameCatalog(snapshot, { fieldGuide: guide, crewId: "gone" }).friends).toEqual([]);
    // Content not downloaded yet: pools it would name are empty, not the full catalog.
    const noContent = campGameCatalog(snapshot, {});
    expect(noContent.creatures).toEqual([]);
    expect(noContent.items).toEqual([]);
    expect(noContent.friends.map((f) => f.id)).toEqual(["pip", "fern"]); // named by the snapshot itself

    // A buddy who is no longer a friend of the crew is dropped.
    const orphaned = book();
    (orphaned.camp!.kits["hero-a"]!.buddies as Record<string, string>)[""] = "not-a-friend";
    expect(campGameCatalog(orphaned, { fieldGuide: guide }).buddy).toBeNull();
  });

  it("leaves the source snapshot unchanged", () => {
    const snapshot = book();
    const before = JSON.stringify(snapshot);
    const catalog = campGameCatalog(snapshot, { fieldGuide: guide, items, crewId: "crew-2", heroId: "hero-b" });
    catalog.creatures.push({ id: "x", kind: "creature", name: "X", art: null, source: "household" });
    expect(JSON.stringify(snapshot)).toBe(before);
  });

  it("deals one picture per distinct image", () => {
    const snapshot = book();
    // The keeper and Pip resolving to one image would count once.
    const shared: FieldGuide = {
      version: 1,
      entries: {
        ...guide.entries,
        "individual.keeper": { ...guide.entries["individual.keeper"]!, art: "/assets/entities/pip/assembled.png" },
      },
    };
    const catalog = campGameCatalog(snapshot, { fieldGuide: shared, items });
    const arts = catalog.pictures.map((p) => p.art ?? `icon:${p.icon}`);
    expect(new Set(arts).size).toBe(arts.length);
    expect(catalog.pictures.map((p) => p.id)).toContain("creature.mosshorn");
  });
});
