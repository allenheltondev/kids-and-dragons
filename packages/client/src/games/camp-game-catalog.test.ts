import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const guide = {
  version: 1,
  entries: {
    "creature.wolf": { id: "creature.wolf", category: "creatures", kind: "creature", title: "Wolf", art: "/a/wolf.webp" },
    "creature.dragon": { id: "creature.dragon", category: "creatures", kind: "creature", title: "Dragon" },
    "biome.moor": { id: "biome.moor", category: "places", kind: "biome", title: "The Moor" },
    "class.knight": { id: "class.knight", category: "classes", kind: "class", title: "Knight" },
  },
} as unknown as FieldGuide;

const find = { firstFoundBy: "p", foundAt: "2024-01-01T00:00:00Z" };
const friend = (id: string, figure: string) => ({ id, name: `N ${id}`, figure, reactions: [], source: "" });
const crew = (id: string | null, friends: ReturnType<typeof friend>[], owned: string[], placed: Record<string, string>) =>
  ({ crew: id, name: id ?? "first", friends, sources: {}, camp: { owned, placed, friends: friends.map((f) => f.id) } });

const snapshot = (): Partial<JournalResponse> =>
  ({
    heroes: [{ id: "h1" }, { id: "h2" }],
    fieldGuide: { "creature.wolf": find, "biome.moor": find, "class.knight": find, "creature.gone": find },
    whereabouts: { chapterId: "c", biome: "biome.undiscovered" },
    camp: {
      crews: [
        crew(null, [friend("f1", "cast/one"), friend("f2", "entities/two")], ["shop_log_bench", "cookfire_pot"], { a: "shop_log_bench", b: "shop_tea_kettle", c: "unknown_piece" }),
        crew("otter", [friend("f3", "cast/three")], ["kept_crew_banner"], { a: "kept_crew_banner" }),
      ],
      kits: { h1: { buddies: { "": "f2", otter: "f3" } }, h2: { buddies: { "": "f1", otter: "f2" } } },
    },
  }) as unknown as Partial<JournalResponse>;

describe("campGameCatalog", () => {
  it("lists only found, guide-resolved creatures and places, undiscovered hidden", () => {
    const c = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(c.creatures).toEqual([{ id: "creature.wolf", name: "Wolf", art: "/a/wolf.webp" }]);
    expect(c.settings).toEqual([{ id: "biome.moor", name: "The Moor", art: null }]);
    expect(JSON.stringify(c)).not.toContain("dragon");
    expect(JSON.stringify(c)).not.toContain("undiscovered");
  });

  it("keeps the two crews apart, with buddy per hero and crew", () => {
    const s = snapshot();
    const first = campGameCatalog(s, { heroId: "h1", fieldGuide: guide });
    expect(first.friends.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(first.friends[0]!.art).toContain("one");
    expect(first.buddy?.id).toBe("f2");
    expect(first.campPieces.map((p) => p.id)).toEqual(["shop_log_bench"]);
    const otter = campGameCatalog(s, { heroId: "h1", crewId: "otter", fieldGuide: guide });
    expect(otter.friends.map((f) => f.id)).toEqual(["f3"]);
    expect(otter.buddy?.id).toBe("f3");
    expect(otter.campPieces.map((p) => p.id)).toEqual(["kept_crew_banner"]);
  });

  it("follows a changed hero, and a buddy no longer in the crew is null", () => {
    const s = snapshot();
    expect(campGameCatalog(s, { heroId: "h2", fieldGuide: guide }).buddy?.id).toBe("f1");
    expect(campGameCatalog(s, { heroId: "h2", crewId: "otter", fieldGuide: guide }).buddy).toBeNull();
  });

  it("borrows nothing for an unknown hero or crew", () => {
    const s = snapshot();
    const noHero = campGameCatalog(s, { heroId: "zz", fieldGuide: guide });
    expect(noHero.buddy).toBeNull();
    expect(noHero.creatures).toHaveLength(1);
    const noCrew = campGameCatalog(s, { crewId: "nope", fieldGuide: guide });
    expect(noCrew).toMatchObject({ friends: [], campPieces: [], buddy: null });
    expect(noCrew.creatures).toHaveLength(1);
  });

  it("tolerates stale and empty saves without falling back to the guide", () => {
    for (const s of [null, undefined, {}, { fieldGuide: {}, camp: { crews: [], kits: {} } }, { heroes: [], camp: { crews: [{ crew: null }] } }] as Partial<JournalResponse>[]) {
      const c = campGameCatalog(s, { fieldGuide: guide });
      expect(c.creatures).toEqual([]);
      expect(c.friends).toEqual([]);
      expect(c.campPieces).toEqual([]);
      expect(c.buddy).toBeNull();
    }
    expect(campGameCatalog(snapshot(), { fieldGuide: null }).creatures).toEqual([]);
    expect(campGameCatalog(snapshot(), {}).settings).toEqual([]);
  });

  it("collapses duplicate placed pieces and leaves the snapshot unchanged", () => {
    const s = snapshot();
    (s.camp!.crews![0]!.camp.placed as Record<string, string>).z = "shop_log_bench";
    const before = JSON.stringify(s);
    const guideBefore = JSON.stringify(guide);
    const c = campGameCatalog(s, { heroId: "h1", fieldGuide: guide });
    expect(c.campPieces.filter((p) => p.id === "shop_log_bench")).toHaveLength(1);
    expect(JSON.stringify(s)).toBe(before);
    expect(JSON.stringify(guide)).toBe(guideBefore);
    expect(campGameCatalog(s, { heroId: "h1", fieldGuide: guide })).toEqual(c);
  });
});
