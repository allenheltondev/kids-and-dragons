import { describe, expect, it } from "vitest";
import { campGameCatalog } from "./camp-games-catalog.js";
import type { FieldGuide } from "./field-guide.js";

const entry = (id: string, category: string, title: string, art?: string) => ({ id, category, kind: category === "places" ? "biome" : "creature", title, ...(art ? { art } : {}) });
const guide = {
  version: 1,
  entries: {
    "creature.bun": entry("creature.bun", "creatures", "Bun", "/art/bun.webp"),
    "creature.newt": entry("creature.newt", "creatures", "Newt"),
    "creature.secret": entry("creature.secret", "creatures", "Secret Drake", "/art/secret.webp"),
    "biome.glade": entry("biome.glade", "places", "The Glade", "/art/glade.webp"),
    "biome.hidden": entry("biome.hidden", "places", "Hidden Vale"),
  },
} as unknown as FieldGuide;

const find = { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00.000Z" };
const friend = (id: string, name: string) => ({ id, name, figure: `entities/${id}`, reactions: [], source: "Met" });
const crewCamp = (crew: string | null, friends: string[], placed: Record<string, string> = {}, owned: string[] = Object.values(placed)) => ({
  crew,
  name: crew ?? "First",
  camp: { revision: 1, frameStage: 2, grownBy: [], dashCash: 0, owned, placed, friends, shopOpen: false },
  friends: friends.map((id) => friend(id, id.toUpperCase())),
  sources: {},
});
const kit = (buddies: Record<string, string>) => ({ revision: 1, style: null, tent: null, color: null, slots: [], unlocked: [], buddies });

const book = () =>
  ({
    heroes: [{ id: "h1" }, { id: "h2" }],
    fieldGuide: { "creature.bun": find, "creature.newt": find, "biome.glade": find, "creature.gone": find },
    finders: {},
    whereabouts: null,
    camp: {
      crews: [
        crewCamp(null, ["mossy", "duck"], { cookfire: "cookfire_pot", awning: "find_noodle_awning", lanterns: "shop_unowned" }, ["cookfire_pot", "find_noodle_awning"]),
        crewCamp("otters", ["pip"], { friends_corner: "find_picnic_blanket" }),
      ],
      kits: { h1: kit({ "": "duck", otters: "pip" }), h2: kit({ "": "mossy" }) },
    },
  }) as never;

describe("campGameCatalog (#802)", () => {
  it("offers found creatures and places with stable ids, names and art", () => {
    const c = campGameCatalog({ journal: book(), guide });
    expect(c.creatures).toEqual([
      { id: "creature.bun", name: "Bun", art: { kind: "entry", ref: "/art/bun.webp" }, source: "household" },
      { id: "creature.newt", name: "Newt", art: null, source: "household" },
    ]);
    expect(c.settings.map((s) => s.id)).toEqual(["biome.glade"]);
  });

  it("keeps household finds, crew friends and the hero's buddy apart", () => {
    const c = campGameCatalog({ journal: book(), guide, heroId: "h1" });
    expect(c.friends.map((f) => [f.id, f.buddy, f.source])).toEqual([["mossy", false, "crew"], ["duck", true, "crew"]]);
    expect(c.friends[1]?.art).toEqual({ kind: "figure", ref: "entities/duck" });
    expect(c.buddy).toEqual({ id: "duck", name: "DUCK", art: { kind: "figure", ref: "entities/duck" }, source: "buddy" });
    expect(c.creatures.every((x) => x.source === "household")).toBe(true);
  });

  it("serves two crews separately", () => {
    const first = campGameCatalog({ journal: book(), guide, heroId: "h1" });
    const otters = campGameCatalog({ journal: book(), guide, heroId: "h1", crew: "otters" });
    expect(first.friends.map((f) => f.id)).toEqual(["mossy", "duck"]);
    expect(first.pieces.map((p) => p.id)).toEqual(["find_noodle_awning", "cookfire_pot"]);
    expect(otters.friends.map((f) => f.id)).toEqual(["pip"]);
    expect(otters.buddy?.id).toBe("pip");
    expect(otters.pieces.map((p) => [p.id, p.name])).toEqual([["find_picnic_blanket", "Picnic blanket"]]);
    expect(campGameCatalog({ journal: book(), guide, crew: "nobody" }).friends).toEqual([]);
  });

  it("follows a changed hero to her own buddy, and none for a hero the book lacks", () => {
    expect(campGameCatalog({ journal: book(), guide, heroId: "h2" }).buddy?.id).toBe("mossy");
    expect(campGameCatalog({ journal: book(), guide, heroId: "h2", crew: "otters" }).buddy).toBeNull();
    expect(campGameCatalog({ journal: book(), guide, heroId: "h9" }).buddy).toBeNull();
    expect(campGameCatalog({ journal: book(), guide }).buddy).toBeNull();
  });

  it("drops a buddy the crew no longer has", () => {
    const b = book() as { camp: { kits: { h1: { buddies: Record<string, string> } } } };
    b.camp.kits.h1.buddies[""] = "ghost";
    const c = campGameCatalog({ journal: b as never, guide, heroId: "h1" });
    expect(c.buddy).toBeNull();
    expect(c.friends.some((f) => f.buddy)).toBe(false);
  });

  it("omits unowned placed pieces", () => {
    expect(campGameCatalog({ journal: book(), guide }).pieces.map((p) => p.id)).not.toContain("shop_unowned");
  });

  it("tolerates a stale save: no camp, no field guide, junk, or nothing at all", () => {
    const empty = { creatures: [], friends: [], buddy: null, settings: [], pieces: [] };
    expect(campGameCatalog({ journal: { heroes: [] }, guide })).toEqual(empty);
    expect(campGameCatalog({ journal: null, guide })).toEqual(empty);
    expect(campGameCatalog({ journal: undefined, guide: undefined })).toEqual(empty);
    expect(campGameCatalog({ journal: { fieldGuide: {}, camp: { crews: [] } } as never, guide })).toEqual(empty);
    expect(campGameCatalog({ journal: { fieldGuide: [1], camp: { crews: [null, 3, { crew: null }] } } as never, guide })).toEqual(empty);
    expect(campGameCatalog({ journal: book(), guide: null }).creatures).toEqual([]);
  });

  it("never offers an undiscovered creature or the whole catalog", () => {
    const all = JSON.stringify(campGameCatalog({ journal: book(), guide, heroId: "h1" }));
    expect(all).not.toContain("creature.secret");
    expect(all).not.toContain("biome.hidden");
    expect(all).not.toContain("creature.gone");
    expect(campGameCatalog({ journal: { fieldGuide: {} } as never, guide }).creatures).toEqual([]);
  });

  it("leaves the snapshot unchanged, even frozen", () => {
    const journal = book();
    const before = structuredClone(journal);
    const deepFreeze = (o: unknown): void => {
      if (typeof o === "object" && o !== null) Object.values(o).forEach(deepFreeze), Object.freeze(o);
    };
    deepFreeze(journal);
    const c = campGameCatalog({ journal, guide, heroId: "h1" });
    expect(journal).toEqual(before);
    // The result shares no objects the caller could mutate the book through.
    c.friends.forEach((f) => f.art && expect(Object.isFrozen(f.art)).toBe(false));
  });

  describe("visible camp pieces from the stored shape", () => {
    const hotspots = [
      { id: "banner", kind: "banner_pole", stage: 1, default: "kept_crew_banner" },
      { id: "fire", kind: "cookfire", stage: 2, default: "cookfire_pot" },
      { id: "awn", kind: "awning", stage: 2 },
      { id: "t1", kind: "trophy", stage: 2 },
      { id: "t2", kind: "trophy", stage: 3 },
    ];
    const trophies = [{ id: "trophy_gemfall", campaign: "gemfall" }, { id: "trophy_moss", campaign: "moss" }];
    const journalAt = (frameStage: number, placed: Record<string, string>, owned: string[], grownBy: string[]) => {
      const b = book() as { camp: { crews: { camp: Record<string, unknown> }[] } };
      Object.assign(b.camp.crews[0]!.camp, { frameStage, placed, owned, grownBy });
      return b as never;
    };
    const ids = (j: never) => campGameCatalog({ journal: j, guide, hotspots, trophies }).pieces.map((p) => [p.id, p.name]);

    it("a new crew shows its banner only", () => {
      expect(ids(journalAt(1, {}, ["kept_crew_banner"], []))).toEqual([["kept_crew_banner", "Crew banner"]]);
    });

    it("a stage-2 crew shows banner, cookfire and its trophy", () => {
      expect(ids(journalAt(2, {}, ["kept_crew_banner", "cookfire_pot"], ["gemfall"]))).toEqual([
        ["kept_crew_banner", "Crew banner"],
        ["cookfire_pot", "Cookfire"],
        ["trophy_gemfall", "Gemfall trophy"],
      ]);
    });

    it("lists a pick instead of the default it replaced, and not an unowned pick", () => {
      expect(ids(journalAt(2, { fire: "find_big_pot", awn: "shop_unowned" }, ["find_big_pot"], [])).map(([id]) => id)).toEqual(["kept_crew_banner", "find_big_pot"]);
    });

    it("hides a trophy whose spot is not unlocked yet", () => {
      expect(ids(journalAt(1, {}, [], ["gemfall"])).map(([id]) => id)).toEqual(["kept_crew_banner"]);
    });
  });
});
