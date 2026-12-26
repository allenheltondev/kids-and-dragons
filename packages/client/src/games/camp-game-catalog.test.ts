import type { FieldGuide, JournalCrewCamp, JournalResponse } from "@kad/shared";
import { describe, expect, it } from "vitest";
import { campGameCatalog } from "./camp-game-catalog";

const guideEntry = (id: string, category: string, title: string, art?: string) => ({ id, category, kind: "creature", title, ...(art ? { art } : {}) });

const guide = {
  version: 1,
  entries: Object.fromEntries(
    [
      guideEntry("creature.mosshorn", "creatures", "Mosshorn", "/assets/entities/mosshorn/assembled.png"),
      guideEntry("creature.unpainted", "creatures", "Unpainted"),
      guideEntry("creature.secret", "creatures", "Secret Beast", "/assets/entities/secret/assembled.png"),
      guideEntry("biome.woods", "places", "Enchanted Woods", "/assets/biomes/woods.webp"),
      guideEntry("biome.secret", "places", "Secret Hollow"),
      guideEntry("individual.pellam", "folk", "Pellam"),
    ].map((e) => [e.id, e]),
  ),
} as unknown as FieldGuide;

const friend = (id: string, name: string, figure: string) => ({ id, name, figure, reactions: [], source: "Met on an adventure" });

const crew = (id: string | null, over: { owned?: string[]; placed?: Record<string, string>; friends?: JournalCrewCamp["friends"] } = {}): JournalCrewCamp => ({
  crew: id,
  name: id ?? "First crew",
  camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned: over.owned ?? [], placed: over.placed ?? {}, friends: [], shopOpen: false },
  friends: over.friends ?? [],
  sources: {},
});

const kit = (buddies: Record<string, string>) => ({ revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies });

const find = { firstFoundBy: "p1", foundAt: "2026-12-01T00:00:00.000Z" };

function book(): JournalResponse {
  return {
    heroes: [{ id: "ada" }, { id: "bo" }],
    fieldGuide: { "creature.mosshorn": find, "creature.unpainted": find, "biome.woods": find, "individual.pellam": find, "creature.retired": find },
    finders: {},
    whereabouts: { chapterId: "gemfall-02", biome: "secret" },
    camp: {
      crews: [
        crew(null, {
          owned: ["shop_log_bench", "shop_striped_awning", "gone_piece"],
          placed: { friends_corner: "shop_log_bench", lanterns: "shop_lantern_string", awning: "gone_piece" },
          friends: [friend("bun", "Bun", "cast/bun"), friend("mosshorn", "Mosshorn", "entities/mosshorn")],
        }),
        crew("otters", {
          owned: ["shop_lantern_string"],
          placed: { lanterns: "shop_lantern_string" },
          friends: [friend("silver_otter", "Silver otter", "entities/silver_otter")],
        }),
      ],
      kits: {
        ada: kit({ "": "bun", otters: "silver_otter" }),
        bo: kit({ "": "mosshorn", otters: "bun" }),
      },
    },
  } as unknown as JournalResponse;
}

const ids = (entries: { id: string }[]) => entries.map((e) => e.id);
const EMPTY = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** The catalog, checking that the book and the guide come out as they went in. */
function read(snapshot: Partial<JournalResponse>, options: { heroId?: string; crewId?: string | null } = {}) {
  const before = structuredClone(snapshot);
  const guideBefore = structuredClone(guide);
  const result = campGameCatalog(deepFreeze(snapshot), { ...options, fieldGuide: deepFreeze(guide) });
  expect(snapshot).toEqual(before);
  expect(guide).toEqual(guideBefore);
  return result;
}

describe("campGameCatalog", () => {
  it("lists only what the household has found, never the rest of the guide", () => {
    const result = read(book());
    expect(result.creatures).toEqual([
      { id: "creature.mosshorn", name: "Mosshorn", art: "/assets/entities/mosshorn/assembled.png" },
      { id: "creature.unpainted", name: "Unpainted", art: null },
    ]);
    expect(result.settings).toEqual([{ id: "biome.woods", name: "Enchanted Woods", art: "/assets/biomes/woods.webp" }]);
    expect(JSON.stringify(result)).not.toMatch(/secret|retired|pellam|gemfall-02/i);
  });

  it("keeps a key with no find record locked", () => {
    const snapshot = { fieldGuide: { "creature.secret": null, "biome.secret": undefined } } as unknown as JournalResponse;
    expect(read(snapshot)).toEqual(EMPTY);
  });

  it("takes the first hero and crew by default, with stable ids, names and art", () => {
    const result = read(book());
    expect(result.friends.map((f) => [f.id, f.name])).toEqual([["bun", "Bun"], ["mosshorn", "Mosshorn"]]);
    expect(result.friends[0]!.art).toContain("/cast/bun/");
    expect(result.friends[1]!.art).toContain("/entities/mosshorn/");
    expect(result.buddy).toEqual(result.friends[0]);
    expect(result.campPieces).toEqual([{ id: "shop_log_bench", name: "Log bench", art: "/assets/camp/pieces/shop-log-bench.png" }]);
    expect(read(book(), { crewId: null })).toEqual(result);
  });

  it("keeps two crews apart and leaves household finds the same", () => {
    const first = read(book());
    const otters = read(book(), { crewId: "otters" });
    expect(ids(otters.friends)).toEqual(["silver_otter"]);
    expect(ids(otters.campPieces)).toEqual(["shop_lantern_string"]);
    expect(otters.buddy?.id).toBe("silver_otter");
    expect(otters.creatures).toEqual(first.creatures);
    expect(otters.settings).toEqual(first.settings);
  });

  it("follows a changed hero, and never borrows another hero's buddy", () => {
    expect(read(book(), { heroId: "bo" }).buddy?.id).toBe("mosshorn");
    // Bo's buddy for the otters is not one of the otters' friends.
    expect(read(book(), { heroId: "bo", crewId: "otters" }).buddy).toBeNull();
    const unknown = read(book(), { heroId: "nobody" });
    expect(unknown.buddy).toBeNull();
    expect(ids(unknown.friends)).toEqual(["bun", "mosshorn"]);
  });

  it("gives an unknown crew its household finds and nothing of another crew", () => {
    const result = read(book(), { crewId: "left" });
    expect(result).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(result.creatures).toHaveLength(2);
    expect(result.settings).toHaveLength(1);
  });

  it("reads a stale save: a hero gone from the book, a friend gone from the crew", () => {
    const stale = book();
    stale.heroes = [stale.heroes[1]!];
    stale.camp!.crews[0]!.friends = [];
    expect(read(stale, { heroId: "ada" }).buddy).toBeNull();
    expect(read(stale)).toMatchObject({ friends: [], buddy: null });
  });

  it("collapses duplicates, and counts the frame's own piece only where it is placed", () => {
    const snapshot = book();
    const bench = friend("bun", "Bun", "cast/bun");
    snapshot.camp!.crews = [
      crew(null, {
        owned: ["shop_log_bench", "shop_log_bench"],
        placed: { friends_corner: "shop_log_bench", lanterns: "shop_log_bench", cookfire: "cookfire_pot", awning: "kept_crew_banner" },
        friends: [bench, bench],
      }),
    ];
    const result = read(snapshot);
    expect(ids(result.campPieces)).toEqual(["cookfire_pot", "shop_log_bench"]);
    expect(ids(result.friends)).toEqual(["bun"]);
  });

  it.each([
    ["no book", null],
    ["an unread book", undefined],
    ["an empty book", {}],
    ["an old save with no camp", { heroes: book().heroes }],
    ["empty collections", { heroes: [], fieldGuide: {}, camp: { crews: [], kits: {} } }],
  ])("is empty for %s", (_, snapshot) => {
    expect(campGameCatalog(snapshot as Partial<JournalResponse> | null | undefined, { fieldGuide: guide })).toEqual(EMPTY);
  });

  it("lists no finds without the guide", () => {
    for (const fieldGuide of [null, undefined]) {
      expect(campGameCatalog(book(), { fieldGuide })).toMatchObject({ creatures: [], settings: [] });
    }
  });
});
