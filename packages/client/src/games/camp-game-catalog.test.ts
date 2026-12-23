import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";

const guide = {
  version: 1,
  entries: {
    "creature.mosshorn": { id: "creature.mosshorn", category: "creatures", kind: "creature", title: "Mosshorn", art: "/art/mosshorn.png" },
    "creature.wisp": { id: "creature.wisp", category: "creatures", kind: "creature", title: "Wisp" },
    "creature.secret": { id: "creature.secret", category: "creatures", kind: "creature", title: "Secret" },
    "biome.fen": { id: "biome.fen", category: "places", kind: "biome", title: "The Fen", art: "/art/fen.png" },
    "biome.hidden": { id: "biome.hidden", category: "places", kind: "biome", title: "Hidden" },
  },
} as unknown as FieldGuide;

const friend = (id: string) => ({ id, name: id.toUpperCase(), figure: `entities/${id}`, reactions: [], source: "" });
const crewCamp = (crew: string | null, friends: string[], owned: string[], placed: Record<string, string>) => ({
  crew,
  name: crew ?? "First",
  camp: { owned, placed, friends, grownBy: [], dashCash: 0, frameStage: 2, revision: 1, shopOpen: false },
  friends: friends.map(friend),
  sources: {},
});

function snapshot(): Partial<JournalResponse> {
  return {
    heroes: [{ id: "h1" }, { id: "h2" }] as never,
    fieldGuide: {
      "creature.mosshorn": {}, "creature.wisp": {}, "biome.fen": {}, "creature.gone": {},
    } as never,
    whereabouts: { chapterId: "x", biome: "creature.secret" },
    camp: {
      crews: [
        crewCamp(null, ["bun", "flick"], ["find_picnic_blanket", "shop_log_bench"], { a: "find_picnic_blanket", b: "find_picnic_blanket", c: "nope" }),
        crewCamp("otters", ["dot"], ["find_wagon_lantern"], { a: "find_wagon_lantern" }),
      ],
      kits: {
        h1: { buddies: { "": "flick", otters: "dot" } },
        h2: { buddies: { "": "gone" } },
      },
    } as never,
  };
}

describe("campGameCatalog", () => {
  it("keeps ids, names and art, and hides what is undiscovered", () => {
    const c = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(c.creatures).toEqual([
      { id: "creature.mosshorn", name: "Mosshorn", art: "/art/mosshorn.png" },
      { id: "creature.wisp", name: "Wisp", art: null },
    ]);
    expect(c.settings).toEqual([{ id: "biome.fen", name: "The Fen", art: "/art/fen.png" }]);
    expect(JSON.stringify(c)).not.toMatch(/secret|hidden|gone/i);
  });

  it("separates two crews", () => {
    const first = campGameCatalog(snapshot(), { heroId: "h1", fieldGuide: guide });
    expect(first.friends.map((f) => f.id)).toEqual(["bun", "flick"]);
    expect(first.friends[0]?.art).toContain("bun");
    expect(first.campPieces.map((p) => p.id)).toEqual(["find_picnic_blanket"]);
    expect(first.campPieces[0]?.name).toBe("Picnic blanket");
    expect(first.buddy?.id).toBe("flick");
    const otters = campGameCatalog(snapshot(), { heroId: "h1", crewId: "otters", fieldGuide: guide });
    expect(otters.friends.map((f) => f.id)).toEqual(["dot"]);
    expect(otters.campPieces.map((p) => p.id)).toEqual(["find_wagon_lantern"]);
    expect(otters.buddy?.id).toBe("dot");
  });

  it("follows the selected hero, and a changed hero keeps no stale buddy", () => {
    expect(campGameCatalog(snapshot(), { heroId: "h2", fieldGuide: guide }).buddy).toBeNull();
    const unknown = campGameCatalog(snapshot(), { heroId: "zzz", fieldGuide: guide });
    expect(unknown.buddy).toBeNull();
    expect(unknown.creatures).toHaveLength(2);
    expect(unknown.friends).toHaveLength(2);
  });

  it("borrows nothing for an unknown crew", () => {
    const c = campGameCatalog(snapshot(), { heroId: "h1", crewId: "ghost", fieldGuide: guide });
    expect(c.friends).toEqual([]);
    expect(c.campPieces).toEqual([]);
    expect(c.buddy).toBeNull();
    expect(c.creatures).toHaveLength(2);
  });

  it("tolerates stale and old saves without filling from the catalog", () => {
    const empty = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
    expect(campGameCatalog(null, {})).toEqual(empty);
    expect(campGameCatalog(undefined, { fieldGuide: guide })).toEqual(empty);
    expect(campGameCatalog({}, { fieldGuide: null })).toEqual(empty);
    expect(campGameCatalog({ fieldGuide: {}, camp: { crews: [], kits: {} } }, { fieldGuide: guide })).toEqual(empty);
    const old = { heroes: snapshot().heroes, fieldGuide: snapshot().fieldGuide };
    const c = campGameCatalog(old, { fieldGuide: guide });
    expect(c.creatures).toHaveLength(2);
    expect(c.friends).toEqual([]);
    const stale = snapshot();
    (stale.camp as never as { kits: Record<string, { buddies: Record<string, string> }> }).kits.h1!.buddies[""] = "removed";
    const s = campGameCatalog(stale, { heroId: "h1", fieldGuide: guide });
    expect(s.buddy).toBeNull();
    expect(s.friends).toHaveLength(2);
  });

  it("leaves the snapshot and guide unchanged and is deterministic", () => {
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
