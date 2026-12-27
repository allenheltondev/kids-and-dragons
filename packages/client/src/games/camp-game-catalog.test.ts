import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import fieldGuideJson from "../../../../content/field-guide.json";
import { campGameCatalog } from "./camp-game-catalog";

const page = (id: string, category: string, title: string, art?: string) => ({ id, category, kind: "creature", title, ...(art ? { art } : {}) });

const guide = {
  version: 1,
  entries: Object.fromEntries(
    [
      page("creature.moth", "creatures", "Lantern Moth", "/assets/entities/moth/assembled.png"),
      page("creature.newt", "creatures", "Ember Newt"),
      page("creature.secret", "creatures", "Secret Beast", "/assets/entities/secret/assembled.png"),
      page("biome.woods", "places", "Enchanted Woods", "/assets/biomes/enchanted_woods/bg.webp"),
      page("location.cave", "places", "Hidden Cave"),
      page("individual.faun", "folk", "A Faun"),
    ].map((p) => [p.id, p]),
  ),
} as unknown as FieldGuide;

const find = { firstFoundBy: "p_1", foundAt: "2026-01-01T00:00:00.000Z" };

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function crew(id: string | null, friends: [string, string, string][], owned: string[], placed: Record<string, string>) {
  return {
    crew: id,
    name: id ?? "First crew",
    camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned, placed, friends: friends.map((f) => f[0]), shopOpen: true },
    friends: friends.map(([fid, name, figure]) => ({ id: fid, name, figure, reactions: [], source: "Met on an adventure" })),
    sources: {},
  };
}

function book(): Partial<JournalResponse> {
  return {
    heroes: [{ id: "c_ada" }, { id: "c_bo" }],
    fieldGuide: { "creature.moth": find, "creature.newt": find, "biome.woods": find, "individual.faun": find, "creature.gone": find },
    finders: {},
    whereabouts: { chapterId: "gemfall-09", biome: "location.cave" },
    camp: {
      crews: [
        crew(null, [["bun", "Bun", "cast/bun"], ["duckling", "Duckling", "entities/duckling"]], ["shop_log_bench", "shop_striped_awning"], { friends_corner: "shop_log_bench" }),
        crew("c_otter", [["mosshorn", "Mosshorn", "entities/mosshorn"]], ["shop_lantern_string", "find_wagon_lantern"], { lanterns: "shop_lantern_string" }),
      ],
      kits: {
        c_ada: { buddies: { "": "bun", c_otter: "mosshorn" } },
        c_bo: { buddies: { "": "duckling" } },
      },
    },
  } as unknown as Partial<JournalResponse>;
}

const ids = (entries: { id: string }[]) => entries.map((e) => e.id);
const read = (snapshot: Partial<JournalResponse> | null | undefined, heroId?: string, crewId?: string | null) =>
  campGameCatalog(snapshot, { ...(heroId !== undefined ? { heroId } : {}), ...(crewId !== undefined ? { crewId } : {}), fieldGuide: guide });
const EMPTY = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };

describe("campGameCatalog", () => {
  it("lists found pages, the crew's friends and pieces and the hero's buddy, with ids, names and art", () => {
    const out = read(book());
    expect(out.creatures).toEqual([
      { id: "creature.moth", name: "Lantern Moth", art: "/assets/entities/moth/assembled.png" },
      { id: "creature.newt", name: "Ember Newt", art: null },
    ]);
    expect(out.settings).toEqual([{ id: "biome.woods", name: "Enchanted Woods", art: "/assets/biomes/enchanted_woods/bg.webp" }]);
    expect(out.friends.map((f) => [f.id, f.name])).toEqual([["bun", "Bun"], ["duckling", "Duckling"]]);
    expect(out.friends[0]!.art).toContain("/cast/bun/");
    expect(out.campPieces).toEqual([{ id: "shop_log_bench", name: expect.any(String), art: expect.stringMatching(/^\/assets\/camp\/.+log-bench/) }]);
    expect(out.buddy).toEqual(out.friends[0]);
  });

  it("keeps two crews apart and shares the household's finds", () => {
    const first = read(book(), "c_ada", null);
    const otter = read(book(), "c_ada", "c_otter");
    expect(ids(otter.friends)).toEqual(["mosshorn"]);
    expect(ids(otter.campPieces)).toEqual(["shop_lantern_string"]);
    expect(otter.buddy?.id).toBe("mosshorn");
    expect(ids(first.friends)).toEqual(["bun", "duckling"]);
    expect(ids(first.campPieces)).toEqual(["shop_log_bench"]);
    expect(otter.creatures).toEqual(first.creatures);
    expect(otter.settings).toEqual(first.settings);
  });

  it("follows the selected hero's buddy", () => {
    expect(read(book(), "c_bo").buddy?.id).toBe("duckling");
    expect(ids(read(book(), "c_bo").friends)).toContain("duckling");
    expect(read(book(), "c_bo", "c_otter").buddy).toBeNull();
  });

  it("selects the first crew listed when it is not the household's first", () => {
    const snapshot = book();
    snapshot.camp!.crews.shift();
    expect(ids(read(snapshot).friends)).toEqual(["mosshorn"]);
    expect(read(snapshot).buddy?.id).toBe("mosshorn");
  });

  it("borrows nothing for an unknown crew or hero", () => {
    const noCrew = read(book(), "c_ada", "c_gone");
    expect(noCrew).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(ids(noCrew.creatures)).toEqual(["creature.moth", "creature.newt"]);
    const noHero = read(book(), "c_gone");
    expect(noHero.buddy).toBeNull();
    expect(ids(noHero.friends)).toEqual(["bun", "duckling"]);
  });

  it("drops what a stale save points at that is no longer there", () => {
    const snapshot = book();
    const first = snapshot.camp!.crews[0]!;
    first.camp.owned = ["shop_log_bench", "shop_log_bench", "retired_piece"];
    first.camp.placed = { a: "shop_log_bench", b: "shop_log_bench", c: "retired_piece", d: "shop_rug" };
    snapshot.camp!.kits["c_ada"]!.buddies = { "": "mosshorn" };
    const out = read(snapshot);
    expect(ids(out.campPieces)).toEqual(["shop_log_bench"]);
    expect(out.buddy).toBeNull();
    expect(ids(out.creatures)).not.toContain("creature.gone");
  });

  it("never shows an undiscovered creature or an unvisited place", () => {
    const text = JSON.stringify(read(book()));
    for (const hidden of ["creature.secret", "Secret Beast", "/secret/", "location.cave", "Hidden Cave", "gemfall-09", "individual.faun"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("reads old, partial and empty saves as empty, never as the whole guide", () => {
    for (const snapshot of [null, undefined, {}, { heroes: [], fieldGuide: {} }, { camp: { crews: [], kits: {} } }, { camp: { crews: [{ crew: null }] } }]) {
      expect(read(snapshot as Partial<JournalResponse>)).toEqual(EMPTY);
    }
    const old = book();
    delete old.camp;
    expect(read(old)).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(ids(read(old).creatures)).toEqual(["creature.moth", "creature.newt"]);
    expect(campGameCatalog(book(), {})).toMatchObject({ creatures: [], settings: [] });
    expect(campGameCatalog(book(), { fieldGuide: null })).toMatchObject({ creatures: [], settings: [] });
  });

  it("reads the shipped guide by the same rules", () => {
    const shipped = fieldGuideJson as unknown as FieldGuide;
    const creature = Object.values(shipped.entries).find((e) => e.category === "creatures")!;
    const out = campGameCatalog({ fieldGuide: { [creature.id]: find, constructor: find } }, { fieldGuide: shipped });
    expect(out.creatures).toEqual([{ id: creature.id, name: creature.title, art: creature.art ?? null }]);
    expect(out.settings).toEqual([]);
  });

  it("is deterministic and leaves its inputs as they were", () => {
    const snapshot = freeze(book());
    const before = structuredClone(snapshot);
    const guideBefore = structuredClone(guide);
    freeze(guide);
    for (const [hero, crewId] of [["c_ada", null], ["c_bo", "c_otter"], ["c_gone", "c_gone"]] as const) {
      expect(read(snapshot, hero, crewId)).toEqual(read(snapshot, hero, crewId));
    }
    expect(snapshot).toEqual(before);
    expect(guide).toEqual(guideBefore);
  });
});
