import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FieldGuide } from "@kad/shared";
import type { CampGameEntry } from "./camp-game-catalog";
import { WHO_AM_I_CLUES, buildWhoAmIRound, validateWhoAmIClues } from "./who-am-i";

const guide = JSON.parse(
  readFileSync(new URL("../../../../content/field-guide.json", import.meta.url), "utf8"),
) as FieldGuide;

const entry = (id: string, art: string | null = `/a/${id}.webp`, name = id): CampGameEntry => ({
  id, kind: "creature", name, art, source: "household",
});
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const clues = { a: ["has horns"], b: ["swims fast"], c: ["sings loudly"], d: ["digs deep"], e: ["glows"] };
const finds = ["a", "b", "c", "d", "e"].map((id) => entry(id));

describe("authored clues", () => {
  const names = Object.fromEntries(Object.keys(WHO_AM_I_CLUES).map((id) => [id, guide.entries[id]?.title ?? ""]));
  it("cover at least eight real creatures including the early discoveries", () => {
    expect(Object.keys(WHO_AM_I_CLUES).length).toBeGreaterThanOrEqual(8);
    for (const id of ["bone_crawler", "cinder_wolf", "cloud_whale", "embermoth", "jackalope"]) {
      expect(WHO_AM_I_CLUES[`creature.${id}`]?.length).toBeGreaterThan(0);
    }
    for (const id of Object.keys(WHO_AM_I_CLUES)) expect(guide.entries[id]?.category).toBe("creatures");
  });
  it("validate against the Field Guide titles, with no name words", () => {
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, names)).toEqual({ ok: true, errors: [] });
  });
  it("share no clue between creatures", () => {
    const all = Object.values(WHO_AM_I_CLUES).flat().map((c) => c.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });
  it("flags leaks, blanks, repeats, empties and unknown ids", () => {
    const r = validateWhoAmIClues(
      { x: ["The Fire Wolf howls", " ", "ok", "ok"], y: [], z: ["fine"] },
      { x: "Fire Wolf", y: "Y", },
    );
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual([
      { code: "name-leak", creatureId: "x" },
      { code: "blank-clue", creatureId: "x" },
      { code: "duplicate-clue", creatureId: "x" },
      { code: "no-clues", creatureId: "y" },
      { code: "unknown-creature", creatureId: "z" },
    ]);
  });
});

describe("buildWhoAmIRound", () => {
  it("plays an early-discovery set with the real clues", () => {
    const creatures = ["bone_crawler", "cinder_wolf", "cloud_whale", "embermoth", "jackalope"].map((n) => {
      const g = guide.entries[`creature.${n}`]!;
      return entry(g.id, g.art ?? null, g.title);
    });
    const r = buildWhoAmIRound({ creatures, random: seeded(3), choiceCount: 4 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.choices).toHaveLength(4);
    expect(r.choices.filter((c) => c.id === r.targetId)).toHaveLength(1);
    expect(r.clues.length).toBeGreaterThan(0);
  });

  it("refuses with too few finds, counting locked, unillustrated and duplicate-art ones out", () => {
    expect(buildWhoAmIRound({ creatures: [], clues }).ok).toBe(false);
    expect(buildWhoAmIRound({ creatures: [entry("a")], clues })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: finds.slice(0, 2), clues, lockedIds: ["b"] })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: [entry("a"), entry("b", null)], clues })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: [entry("a", "/same"), entry("b", "/same")], clues })).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("never shows locked or duplicate-art creatures, and never targets an unsupported one", () => {
    const creatures = [entry("a"), entry("b"), entry("c", "/dup"), entry("d", "/dup"), entry("e"), entry("nope")];
    for (let s = 1; s <= 40; s++) {
      const r = buildWhoAmIRound({ creatures, clues, lockedIds: ["e"], random: seeded(s), choiceCount: 4 });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const ids = r.choices.map((c) => c.id);
      expect(ids).not.toContain("e");
      expect(ids).not.toContain("c");
      expect(ids).not.toContain("d");
      expect(r.targetId).not.toBe("nope");
      expect(new Set(r.choices.map((c) => c.art)).size).toBe(ids.length);
    }
  });

  it("reports no supported target when nothing has clues", () => {
    expect(buildWhoAmIRound({ creatures: finds, clues: {} })).toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("drops name-leaking clues, and a creature left with none is unsupported", () => {
    const creatures = [entry("a", "/a", "Horn"), entry("b", "/b", "B")];
    const r = buildWhoAmIRound({ creatures, clues: { a: ["a horn grows"], b: ["swims"] }, random: () => 0 });
    expect(r.ok && r.targetId).toBe("b");
    expect(buildWhoAmIRound({ creatures: [creatures[0]!, entry("c")], clues: { a: ["a horn grows"] } }))
      .toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("skips ambiguous targets and refuses when none is fair", () => {
    const shared = { a: ["same"], b: ["same"], c: ["unique"] };
    for (let s = 1; s <= 20; s++) {
      const r = buildWhoAmIRound({ creatures: finds.slice(0, 3), clues: shared, random: seeded(s) });
      expect(r.ok && r.targetId).toBe("c");
    }
    expect(buildWhoAmIRound({ creatures: finds.slice(0, 2), clues: { a: ["same"], b: ["same"] } }))
      .toEqual({ ok: false, reason: "ambiguous" });
    // A locked twin does not make the clue ambiguous.
    const r = buildWhoAmIRound({ creatures: finds.slice(0, 2), clues: { a: ["same"], b: ["same"] }, lockedIds: ["b"] });
    expect(r).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("clamps the choice count to 2-4 and to availability", () => {
    const n = (choiceCount: number, creatures = finds) => {
      const r = buildWhoAmIRound({ creatures, clues, choiceCount, random: seeded(5) });
      return r.ok ? r.choices.length : -1;
    };
    expect(n(0)).toBe(2);
    expect(n(-3)).toBe(2);
    expect(n(9)).toBe(4);
    expect(n(4, finds.slice(0, 3))).toBe(3);
    expect(buildWhoAmIRound({ creatures: finds, clues, random: seeded(5) })).toMatchObject({ ok: true });
  });

  it("is deterministic under a seed and moves the answer across seeds", () => {
    const run = (s: number) => buildWhoAmIRound({ creatures: finds, clues, random: seeded(s), choiceCount: 4 });
    expect(run(7)).toEqual(run(7));
    const positions = new Set<number>();
    for (let s = 1; s <= 60; s++) {
      const r = run(s);
      if (r.ok) positions.add(r.choices.findIndex((c) => c.id === r.targetId));
    }
    expect(positions.size).toBe(4);
    // Extreme random values stay in range.
    expect(buildWhoAmIRound({ creatures: finds, clues, random: () => 1 }).ok).toBe(true);
    expect(buildWhoAmIRound({ creatures: finds, clues, random: () => 0 }).ok).toBe(true);
  });

  it("does not mutate its input and returns copies", () => {
    const creatures = finds.map((e) => ({ ...e }));
    const copy = JSON.parse(JSON.stringify({ creatures, clues, locked: ["e"] }));
    const r = buildWhoAmIRound({ creatures, clues, lockedIds: ["e"], random: seeded(2) });
    expect({ creatures, clues, locked: ["e"] }).toEqual(copy);
    if (r.ok) expect(creatures).not.toContain(r.choices[0]);
  });
});
