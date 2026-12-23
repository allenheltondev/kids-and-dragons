import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { CREW_PIECE_ART } from "../world/camp-scene";
import { campGameCatalog } from "./camp-game-catalog";

const [P1, P2] = CREW_PIECE_ART.map((p) => p.id);
const find = { firstFoundBy: "p", foundAt: "2024-01-01T00:00:00Z" };
const guide = {
  version: 1,
  entries: {
    "creature.otter": { id: "creature.otter", category: "creatures", kind: "creature", title: "Otter", art: "/art/otter.webp" },
    "creature.ghost": { id: "creature.ghost", category: "creatures", kind: "creature", title: "Ghost" },
    "biome.fen": { id: "biome.fen", category: "places", kind: "biome", title: "The Fen" },
    "biome.peak": { id: "biome.peak", category: "places", kind: "biome", title: "Peak" },
  },
} as unknown as FieldGuide;

const friend = (id: string) => ({ id, name: id.toUpperCase(), figure: `cast/${id}`, reactions: [], source: "" });
const view = (owned: string[], placed: Record<string, string>) => ({ revision: 1, frameStage: 1, grownBy: [], dashCash: 0, owned, placed, friends: [], shopOpen: false });
const snapshot = (): Partial<JournalResponse> =>
  ({
    heroes: [{ id: "h1" }, { id: "h2" }],
    fieldGuide: { "creature.otter": find, "biome.fen": find, "creature.unknown": find },
    whereabouts: { chapterId: "c", biome: "biome.peak" },
    camp: {
      crews: [
        { crew: null, name: "A", camp: view([P1!, P2!], { s1: P1!, s2: "nope", s3: P1! }), friends: [friend("pip"), friend("pip"), friend("moss")], sources: {} },
        { crew: "b", name: "B", camp: view([P2!], { s1: P2! }), friends: [friend("ash")], sources: {} },
      ],
      kits: { h1: { buddies: { "": "moss", b: "ash" } }, h2: { buddies: { "": "gone" } } },
    },
  }) as unknown as Partial<JournalResponse>;

describe("campGameCatalog", () => {
  it("keeps two crews apart and leaves the snapshot alone", () => {
    const s = snapshot();
    const before = JSON.stringify(s);
    const a = campGameCatalog(s, { heroId: "h1", fieldGuide: guide });
    const b = campGameCatalog(s, { heroId: "h1", crewId: "b", fieldGuide: guide });
    expect(a.friends.map((f) => f.id)).toEqual(["pip", "moss"]);
    expect(a.friends[0]!.art).toContain("pip");
    expect(a.buddy?.id).toBe("moss");
    expect(a.campPieces.map((p) => p.id)).toEqual([P1]);
    expect(b.friends.map((f) => f.id)).toEqual(["ash"]);
    expect(b.buddy?.id).toBe("ash");
    expect(b.campPieces.map((p) => p.id)).toEqual([P2]);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("follows the changed hero and drops a stale buddy", () => {
    expect(campGameCatalog(snapshot(), { heroId: "h2", fieldGuide: guide }).buddy).toBeNull();
    expect(campGameCatalog(snapshot(), { fieldGuide: guide }).buddy?.id).toBe("moss");
    expect(campGameCatalog(snapshot(), { heroId: "zzz", fieldGuide: guide }).buddy).toBeNull();
  });

  it("returns only discovered guide entries, never stale whereabouts", () => {
    const c = campGameCatalog(snapshot(), { fieldGuide: guide });
    expect(c.creatures).toEqual([{ id: "creature.otter", name: "Otter", art: "/art/otter.webp" }]);
    expect(c.settings).toEqual([{ id: "biome.fen", name: "The Fen", art: null }]);
    expect(JSON.stringify(c)).not.toMatch(/ghost|peak|Peak/);
  });

  it("borrows nothing for an unknown crew", () => {
    const c = campGameCatalog(snapshot(), { heroId: "h1", crewId: "nope", fieldGuide: guide });
    expect(c.friends).toEqual([]);
    expect(c.campPieces).toEqual([]);
    expect(c.buddy).toBeNull();
    expect(c.creatures).toHaveLength(1);
  });

  it("tolerates old saves and empty input without a catalog fallback", () => {
    const empty = { creatures: [], settings: [], friends: [], campPieces: [], buddy: null };
    expect(campGameCatalog(null, {})).toEqual(empty);
    expect(campGameCatalog(undefined, { fieldGuide: guide })).toEqual(empty);
    expect(campGameCatalog({ fieldGuide: {}, camp: { crews: [], kits: {} } }, { fieldGuide: guide })).toEqual(empty);
    const old = campGameCatalog({ fieldGuide: snapshot().fieldGuide! }, { fieldGuide: null });
    expect(old).toEqual(empty);
  });
});
