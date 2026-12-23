import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalCrewCamp, JournalFriend, JournalKit, JournalResponse, ResolvedCharacter } from "@kad/shared";
import fieldGuide from "../../../../content/field-guide.json";
import { campGamesCatalog } from "./camp-games-catalog";

const guide = fieldGuide as unknown as FieldGuide;

const FOUND = { firstFoundBy: "player-1", foundAt: "2026-10-01T00:00:00.000Z" };

const friend = (id: string, name: string, figure: string): JournalFriend => ({ id, name, figure, reactions: [], source: "Met on an adventure" });
const BUN = friend("bun", "Bun", "cast/bun");
const MOSSHORN = friend("mosshorn", "Mosshorn", "entities/mosshorn");
const DUCKLING = friend("duckling", "Duckling", "entities/duckling");

function crewCamp(crew: string | null, name: string, friends: JournalFriend[], owned: string[], sources: string[] = owned): JournalCrewCamp {
  return {
    crew,
    name,
    camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned, placed: {}, friends: friends.map((f) => f.id), shopOpen: false },
    friends,
    sources: Object.fromEntries(sources.map((id) => [id, "Found on an adventure"])),
  };
}

const kit = (buddies: Record<string, string>): JournalKit => ({ revision: 1, style: null, tent: null, color: null, slots: [null, null], unlocked: [], buddies });

const hero = (id: string) => ({ id }) as unknown as ResolvedCharacter;

function snapshot(): JournalResponse {
  return {
    heroes: [hero("pip"), hero("juniper")],
    fieldGuide: { "creature.embermoth": FOUND, "location.bramblewood": FOUND, "biome.plains": FOUND, "class.thornguard": FOUND },
    finders: {},
    whereabouts: null,
    camp: {
      crews: [
        crewCamp(null, "The Otter Crew", [BUN, MOSSHORN], ["find_picnic_blanket"], ["find_picnic_blanket", "cookfire_pot"]),
        crewCamp("crew-2", "The Owl Crew", [DUCKLING, BUN], ["shop_log_bench"]),
      ],
      kits: { pip: kit({ "": "mosshorn", "crew-2": "duckling" }), juniper: kit({ "": "bun" }) },
    },
  };
}

/** Frozen all the way down, so any write to the source throws. */
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** A catalog from a frozen copy of `journal`, checked unchanged afterwards. */
function read(journal: JournalResponse, heroId: string | null, crew?: string | null) {
  const source = freeze(structuredClone(journal));
  const catalog = campGamesCatalog({ journal: source, guide, heroId, crew });
  expect(source).toEqual(journal);
  return catalog;
}

const ids = (entries: readonly { id: string }[] | undefined) => entries?.map((e) => e.id);
const EMPTY_HOUSEHOLD = { creatures: [], settings: [] };

describe("campGamesCatalog", () => {
  it("keeps ids, names and art, with household finds apart from crew friends and the buddy", () => {
    const catalog = read(snapshot(), "pip", null);
    expect(catalog.household.creatures).toEqual([
      { id: "creature.embermoth", name: guide.entries["creature.embermoth"]!.title, art: guide.entries["creature.embermoth"]!.art },
    ]);
    expect(ids(catalog.household.settings)).toEqual(["biome.plains", "location.bramblewood"]);
    expect(catalog.crew).toMatchObject({ id: null, name: "The Otter Crew" });
    expect(catalog.crew!.friends[0]).toEqual({ id: "bun", name: "Bun", figure: "cast/bun", art: "/assets/cast/bun/assembled.png" });
    expect(catalog.crew!.pieces.map((p) => p.id)).toEqual(["cookfire_pot", "find_picnic_blanket"]);
    expect(catalog.crew!.pieces[0]).toEqual({ id: "cookfire_pot", name: "Cookfire", art: "/assets/camp/frames/stage2/cookfire.png" });
    expect(catalog.buddy).toEqual({ id: "mosshorn", name: "Mosshorn", figure: "entities/mosshorn", art: "/assets/entities/mosshorn/assembled.png" });
  });

  it("gives each crew its own friends, pieces and buddy, and every crew the same household finds", () => {
    const otters = read(snapshot(), "pip", null);
    const owls = read(snapshot(), "pip", "crew-2");
    expect(ids(otters.crew?.friends)).toEqual(["bun", "mosshorn"]);
    expect(ids(owls.crew?.friends)).toEqual(["duckling", "bun"]);
    expect(ids(owls.crew?.pieces)).toEqual(["shop_log_bench"]);
    expect(owls.buddy?.id).toBe("duckling");
    expect(owls.household).toEqual(otters.household);
  });

  it("follows the selected hero's buddy, and never borrows one", () => {
    expect(read(snapshot(), "pip", null).buddy?.id).toBe("mosshorn");
    expect(read(snapshot(), "juniper", null).buddy?.id).toBe("bun");
    // None picked in this crew, a hero the book no longer has, and no hero open.
    expect(read(snapshot(), "juniper", "crew-2").buddy).toBeNull();
    expect(read(snapshot(), "gone", null).buddy).toBeNull();
    expect(read(snapshot(), null, null).buddy).toBeNull();
    expect(read(snapshot(), "juniper", null).crew).toEqual(read(snapshot(), "pip", null).crew);
  });

  it("opens the first crew when none is named, and no other crew in place of a missing one", () => {
    expect(read(snapshot(), "pip").crew?.name).toBe("The Otter Crew");
    const gone = read(snapshot(), "pip", "crew-gone");
    expect(gone.crew).toBeNull();
    expect(gone.buddy).toBeNull();
    expect(ids(gone.household.creatures)).toEqual(["creature.embermoth"]);
  });

  it("leaves out what has not been found, however much the content holds", () => {
    const creatures = Object.values(guide.entries).filter((e) => e.category === "creatures");
    expect(creatures.length).toBeGreaterThan(1);
    expect(ids(read(snapshot(), "pip").household.creatures)).not.toContain("creature.cinder_wolf");

    const nothing = read({ ...snapshot(), fieldGuide: {}, camp: { crews: [crewCamp(null, "The Otter Crew", [], [])], kits: {} } }, "pip");
    expect(nothing).toEqual({ household: EMPTY_HOUSEHOLD, crew: { id: null, name: "The Otter Crew", friends: [], pieces: [] }, buddy: null });
  });

  it("reads a stale save: references to what is not there are left out", () => {
    const stale = snapshot();
    stale.fieldGuide["creature.retired"] = FOUND;
    stale.fieldGuide["constructor"] = FOUND;
    const crew = stale.camp!.crews[0]!;
    crew.camp.owned.push("shop_retired_piece");
    crew.sources["find_retired_piece"] = "Found on an adventure";
    crew.friends.push(friend("ghost", "Ghost", "not a figure"));
    stale.camp!.kits["pip"] = kit({ "": "a_friend_this_crew_never_made" });

    const catalog = read(stale, "pip", null);
    expect(ids(catalog.household.creatures)).toEqual(["creature.embermoth"]);
    expect(ids(catalog.crew?.pieces)).toEqual(["cookfire_pot", "find_picnic_blanket"]);
    expect(catalog.crew?.friends.at(-1)).toMatchObject({ id: "ghost", art: null });
    expect(catalog.buddy).toBeNull();
  });

  it("tolerates old saves with parts missing", () => {
    // From before the camp was saved with the book (#629).
    const { camp: _camp, ...older } = snapshot();
    const noCamp = read(older, "pip");
    expect(noCamp.crew).toBeNull();
    expect(noCamp.buddy).toBeNull();
    expect(ids(noCamp.household.creatures)).toEqual(["creature.embermoth"]);

    // The least a saved book is checked for (store/persistence.ts `validSavedJournal`).
    const bare = read({ heroes: [] } as unknown as JournalResponse, "pip");
    expect(bare).toEqual({ household: EMPTY_HOUSEHOLD, crew: null, buddy: null });

    const hollow = read({ heroes: [hero("pip")], camp: { crews: [{ crew: null, name: "The Otter Crew" }] } } as unknown as JournalResponse, "pip");
    expect(hollow.crew).toEqual({ id: null, name: "The Otter Crew", friends: [], pieces: [] });
    expect(hollow.buddy).toBeNull();
  });

  it("lists nothing before there is a book or a Field Guide", () => {
    expect(campGamesCatalog({ journal: null, guide, heroId: "pip" })).toEqual({ household: EMPTY_HOUSEHOLD, crew: null, buddy: null });
    const noGuide = campGamesCatalog({ journal: snapshot(), guide: null, heroId: "pip" });
    expect(noGuide.household).toEqual(EMPTY_HOUSEHOLD);
    expect(noGuide.buddy?.id).toBe("mosshorn");
  });
});
