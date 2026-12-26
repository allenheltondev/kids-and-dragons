import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalCrewCamp, JournalKit, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const page = (id: string, category: string, title: string, art?: string) => ({ id, category, title, ...(art ? { art } : {}) });

const GUIDE = {
  version: 1,
  entries: Object.fromEntries(
    [
      page("creature.moth", "creatures", "Lantern Moth", "/assets/entities/moth/assembled.png"),
      page("creature.newt", "creatures", "Newt"),
      page("creature.secret", "creatures", "Secret Beast", "/assets/entities/secret/assembled.png"),
      page("location.bridge", "places", "Ashspan Bridge", "/assets/biomes/bridge/bg.webp"),
      page("location.hidden", "places", "Hidden Gate"),
      page("individual.posy", "folk", "Posy"),
    ].map((p) => [p.id, p]),
  ),
} as unknown as FieldGuide;

const friend = (id: string, name: string, figure: string) => ({ id, name, figure, reactions: ["Hello!"], source: "Met on an adventure" });

function crew(id: string | null, friends: JournalCrewCamp["friends"], owned: string[], placed: Record<string, string>): JournalCrewCamp {
  return {
    crew: id,
    name: id ?? "First Crew",
    camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned, placed, friends: friends.map((f) => f.id), shopOpen: false },
    friends,
    sources: {},
  };
}

const kit = (buddies: Record<string, string>): JournalKit => ({ revision: 1, style: null, tent: null, color: null, slots: [null, null], unlocked: [], buddies });

const find = { firstFoundBy: "p_1", foundAt: "2026-11-01T00:00:00.000Z" };

/** A book with two heroes in two crews. */
function book(): JournalResponse {
  return {
    heroes: [{ id: "c_ada" }, { id: "c_bo" }],
    fieldGuide: { "location.bridge": find, "creature.newt": find, "creature.moth": find, "individual.posy": find },
    finders: {},
    whereabouts: { chapterId: "secret-chapter", biome: "location.hidden" },
    camp: {
      crews: [
        crew(null, [friend("bun", "Bun", "entities/bun"), friend("duckling", "Duckling", "cast/duckling")], ["shop_striped_awning", "shop_log_bench"], {
          awning: "shop_striped_awning",
          banner_pole: "kept_crew_banner",
        }),
        crew("crew_otter", [friend("silver_otter", "Silver Otter", "entities/silver_otter")], ["shop_lantern_string"], {
          lanterns: "shop_lantern_string",
        }),
      ],
      kits: { c_ada: kit({ "": "duckling", crew_otter: "silver_otter" }), c_bo: kit({ "": "bun" }) },
    },
  } as unknown as JournalResponse;
}

const ids = (entries: { id: string }[]) => entries.map((e) => e.id);

/** Freeze all the way down, so any write to an input throws. */
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

describe("campGameCatalog", () => {
  it("defaults to the first hero and crew, with names, art and the buddy kept among the friends", () => {
    const got = campGameCatalog(book(), { fieldGuide: GUIDE });
    expect(got.creatures).toEqual([
      { id: "creature.moth", name: "Lantern Moth", art: "/assets/entities/moth/assembled.png" },
      { id: "creature.newt", name: "Newt", art: null },
    ]);
    expect(got.settings).toEqual([{ id: "location.bridge", name: "Ashspan Bridge", art: "/assets/biomes/bridge/bg.webp" }]);
    expect(got.friends.map((f) => [f.id, f.name])).toEqual([["bun", "Bun"], ["duckling", "Duckling"]]);
    expect(got.friends[0]!.art).toContain("/bun/");
    expect(got.buddy).toEqual(got.friends[1]);
    expect(got.campPieces.map((p) => [p.id, p.name])).toEqual([
      ["kept_crew_banner", "Crew banner"],
      ["shop_striped_awning", "Striped awning"],
    ]);
    for (const piece of got.campPieces) expect(piece.art).toMatch(/^\/assets\/camp\//);
    expect(campGameCatalog(book(), { crewId: null, fieldGuide: GUIDE })).toEqual(got);
  });

  it("keeps the two crews apart, and household finds in both", () => {
    const first = campGameCatalog(book(), { heroId: "c_ada", fieldGuide: GUIDE });
    const otter = campGameCatalog(book(), { heroId: "c_ada", crewId: "crew_otter", fieldGuide: GUIDE });
    expect(ids(otter.friends)).toEqual(["silver_otter"]);
    expect(ids(otter.campPieces)).toEqual(["shop_lantern_string"]);
    expect(otter.buddy?.id).toBe("silver_otter");
    expect(otter.creatures).toEqual(first.creatures);
    expect(otter.settings).toEqual(first.settings);
  });

  it("follows a changed hero, and borrows no buddy for one with none or one not in the book", () => {
    const of = (heroId: string, crewId?: string) => campGameCatalog(book(), { heroId, ...(crewId ? { crewId } : {}), fieldGuide: GUIDE });
    expect(of("c_bo").buddy?.id).toBe("bun");
    expect(of("c_bo", "crew_otter").buddy).toBeNull();
    const gone = of("c_gone");
    expect(gone.buddy).toBeNull();
    expect(ids(gone.creatures)).toEqual(["creature.moth", "creature.newt"]);
  });

  it("gives an unknown crew its household finds and nothing of another crew's", () => {
    const got = campGameCatalog(book(), { crewId: "crew_gone", fieldGuide: GUIDE });
    expect(got).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(got.creatures).toHaveLength(2);
    expect(got.settings).toHaveLength(1);
  });

  it("never shows an undiscovered creature, an unvisited place or the stale whereabouts", () => {
    const text = JSON.stringify(campGameCatalog(book(), { fieldGuide: GUIDE }));
    for (const spoiler of ["secret", "Secret Beast", "location.hidden", "Hidden Gate", "individual.posy"]) expect(text).not.toContain(spoiler);
  });

  it("drops a stale save's references: a gone buddy, unowned and unknown pieces, pages the guide lost", () => {
    const stale = book();
    stale.fieldGuide["creature.retired"] = find;
    stale.fieldGuide["constructor"] = find;
    stale.camp!.kits["c_ada"] = kit({ "": "silver_otter" });
    stale.camp!.crews[0] = crew(null, [friend("bun", "Bun", "not a figure")], ["shop_striped_awning", "shop_retired", "shop_log_bench"], {
      awning: "shop_striped_awning",
      friends_corner: "shop_striped_awning",
      lanterns: "shop_lantern_string",
      banner_pole: "shop_retired",
    });
    const got = campGameCatalog(stale, { fieldGuide: GUIDE });
    expect(got.buddy).toBeNull();
    expect(got.friends).toEqual([{ id: "bun", name: "Bun", art: null }]);
    expect(ids(got.campPieces)).toEqual(["shop_striped_awning"]);
    expect(ids(got.creatures)).toEqual(["creature.moth", "creature.newt"]);
  });

  it("tolerates no book, an old save and empty collections without filling them in", () => {
    const empty = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
    for (const snapshot of [null, undefined, {}]) expect(campGameCatalog(snapshot, { fieldGuide: GUIDE })).toEqual(empty);
    expect(campGameCatalog({ heroes: [], fieldGuide: {}, camp: { crews: [], kits: {} } }, { fieldGuide: GUIDE })).toEqual(empty);

    const old = book();
    delete old.camp;
    const got = campGameCatalog(old, { heroId: "c_ada", fieldGuide: GUIDE });
    expect(got).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(got.creatures).toHaveLength(2);

    for (const fieldGuide of [undefined, null]) {
      expect(campGameCatalog(book(), { fieldGuide })).toMatchObject({ creatures: [], settings: [] });
    }
  });

  it("leaves its inputs as they were, and answers the same twice", () => {
    const snapshot = freeze(book());
    const guide = freeze(structuredClone(GUIDE));
    const before = structuredClone(snapshot);
    const options = freeze({ heroId: "c_ada", crewId: "crew_otter", fieldGuide: guide });
    const got = campGameCatalog(snapshot, options);
    expect(campGameCatalog(snapshot, options)).toEqual(got);
    expect(snapshot).toEqual(before);
    expect(guide).toEqual(GUIDE);
  });
});
