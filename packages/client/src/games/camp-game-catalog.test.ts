import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const find = { firstFoundBy: "p1", foundAt: "2024-01-01T00:00:00Z" };
const guide = {
  version: 1,
  entries: {
    "creature.moss": { id: "creature.moss", category: "creatures", title: "Mosshorn", art: "/art/moss.png" },
    "creature.ember": { id: "creature.ember", category: "creatures", title: "Ember Drake" },
    "place.bridge": { id: "place.bridge", category: "places", title: "Ashspan Bridge", art: "/art/bridge.png" },
    "class.wiz": { id: "class.wiz", category: "classes", title: "Wizard" },
  },
} as unknown as FieldGuide;

const friend = (id: string, name: string, figure: string) => ({ id, name, figure, reactions: [], source: "" });
const crewCamp = (crew: string | null, name: string, owned: string[], placed: Record<string, string>, friends: ReturnType<typeof friend>[]) =>
  ({ crew, name, camp: { owned, placed, friends: friends.map((f) => f.id) }, friends, sources: {} });

function snapshot(): Partial<JournalResponse> {
  return {
    heroes: [{ id: "h1" }, { id: "h2" }] as never,
    fieldGuide: { "creature.moss": find, "place.bridge": find, "class.wiz": find, "creature.gone": find },
    whereabouts: { chapterId: "creature.ember", biome: "place.hidden" },
    camp: {
      crews: [
        crewCamp(null, "First", ["find_picnic_blanket", "shop_lantern_string"], { a: "find_picnic_blanket", b: "find_picnic_blanket", c: "nope" }, [friend("mosshorn", "Mosshorn", "entities/mosshorn"), friend("fox", "Fox", "cast/fox")]),
        crewCamp("otters", "Otters", ["cookfire_pot"], { a: "cookfire_pot" }, [friend("otter", "Otter", "entities/otter")]),
      ],
      kits: { h1: { buddies: { "": "fox", otters: "otter" } }, h2: { buddies: { "": "gone" } } },
    } as never,
  };
}

describe("campGameCatalog", () => {
  it("reads only discovered, resolvable finds", () => {
    const c = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(c.creatures).toEqual([{ id: "creature.moss", name: "Mosshorn", art: "/art/moss.png" }]);
    expect(c.settings).toEqual([{ id: "place.bridge", name: "Ashspan Bridge", art: "/art/bridge.png" }]);
    expect(JSON.stringify(c)).not.toContain("Ember");
  });

  it("serves two crews without borrowing", () => {
    const first = campGameCatalog(snapshot(), { heroId: "h1", fieldGuide: guide });
    expect(first.friends.map((f) => f.id)).toEqual(["mosshorn", "fox"]);
    expect(first.friends[1]!.art).toContain("fox");
    expect(first.campPieces.map((p) => p.id)).toEqual(["find_picnic_blanket"]);
    expect(first.buddy?.id).toBe("fox");
    const otters = campGameCatalog(snapshot(), { heroId: "h1", crewId: "otters", fieldGuide: guide });
    expect(otters.friends.map((f) => f.id)).toEqual(["otter"]);
    expect(otters.campPieces.map((p) => p.id)).toEqual(["cookfire_pot"]);
    expect(otters.buddy?.id).toBe("otter");
  });

  it("follows a changed hero and drops a stale buddy", () => {
    expect(campGameCatalog(snapshot(), { heroId: "h2" }).buddy).toBeNull();
    expect(campGameCatalog(snapshot(), { heroId: "h2" }).friends).toHaveLength(2);
    expect(campGameCatalog(snapshot(), { heroId: "zzz" }).buddy).toBeNull();
  });

  it("returns finds but nothing of an unknown crew", () => {
    const c = campGameCatalog(snapshot(), { crewId: "ghost", fieldGuide: guide });
    expect(c.creatures).toHaveLength(1);
    expect(c.friends).toEqual([]);
    expect(c.campPieces).toEqual([]);
    expect(c.buddy).toBeNull();
  });

  it("tolerates a stale save, nulls and empties", () => {
    const empty = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
    expect(campGameCatalog(null, {})).toEqual(empty);
    expect(campGameCatalog(undefined, { fieldGuide: guide })).toEqual(empty);
    expect(campGameCatalog({ fieldGuide: {}, camp: { crews: [], kits: {} } }, { fieldGuide: guide })).toEqual(empty);
    const old = snapshot();
    delete old.camp;
    const c = campGameCatalog(old, { fieldGuide: guide });
    expect(c.creatures).toHaveLength(1);
    expect(c.friends).toEqual([]);
    expect(campGameCatalog(snapshot(), { fieldGuide: null }).creatures).toEqual([]);
  });

  it("leaves the snapshot and guide unchanged", () => {
    const snap = snapshot();
    const before = JSON.stringify(snap);
    const guideBefore = JSON.stringify(guide);
    const a = campGameCatalog(snap, { heroId: "h1", fieldGuide: guide });
    const b = campGameCatalog(snap, { heroId: "h1", fieldGuide: guide });
    expect(a).toEqual(b);
    expect(JSON.stringify(snap)).toBe(before);
    expect(JSON.stringify(guide)).toBe(guideBefore);
  });
});
