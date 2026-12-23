/**
 * Camp Games: Who Am I? (#808). Clue content against the real Field Guide,
 * and round building with controlled randomness.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildWhoAmIRound, validateWhoAmIClues, WHO_AM_I_CLUES, type WhoAmICreature } from "./who-am-i";

const guide = JSON.parse(readFileSync(new URL("../../../../content/field-guide.json", import.meta.url), "utf8")) as {
  entries: Record<string, { title: string; art: string | null; category: string }>;
};

/** Deterministic generator (mulberry32). */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const find = (id: string): WhoAmICreature => ({ id, name: guide.entries[id]!.title, art: guide.entries[id]!.art });
const early = ["bone_crawler", "cinder_wolf", "cloud_whale", "embermoth", "jackalope"].map((n) => find(`creature.${n}`));

describe("curated clues", () => {
  it("cover at least eight real Field Guide creatures, including the early discoveries", () => {
    const ids = Object.keys(WHO_AM_I_CLUES);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    for (const e of early) expect(ids).toContain(e.id);
    for (const id of ids) {
      expect(guide.entries[id]?.category, id).toBe("creatures");
      expect(WHO_AM_I_CLUES[id]!.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("never say the creature's name and validate against Field Guide titles", () => {
    const names = Object.fromEntries(Object.keys(guide.entries).map((id) => [id, guide.entries[id]!.title]));
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, names)).toEqual({ ok: true, errors: [] });
    expect(validateWhoAmIClues().ok).toBe(true);
  });

  it("reports leaks, blanks, duplicates, empties and unknown ids", () => {
    const result = validateWhoAmIClues(
      {
        "creature.cinder_wolf": ["The Cinder Wolf howls."],
        "creature.jackalope": ["", "Fast.", "fast."],
        "creature.cloud_whale": [],
        "creature.nope": ["Hi."],
      },
      { "creature.cinder_wolf": "Cinder Wolf", "creature.jackalope": "Jackalope", "creature.cloud_whale": "Cloud Whale" },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { code: "name-leak", creatureId: "creature.cinder_wolf" },
      { code: "blank-clue", creatureId: "creature.jackalope" },
      { code: "duplicate-clue", creatureId: "creature.jackalope" },
      { code: "no-clues", creatureId: "creature.cloud_whale" },
      { code: "unknown-creature", creatureId: "creature.nope" },
    ]);
  });
});

describe("buildWhoAmIRound", () => {
  it("builds a playable round from the early discoveries", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const round = buildWhoAmIRound({ creatures: early, random: seeded(seed) });
      if (!round.ok) throw new Error("expected a round");
      expect(round.choices).toHaveLength(4);
      expect(round.choices.filter((c) => c.id === round.targetId)).toHaveLength(1);
      expect(new Set(round.choices.map((c) => c.art)).size).toBe(4);
      expect(round.clues.length).toBeGreaterThan(0);
    }
  });

  it("is deterministic for a seed, varies the target position, and mutates nothing", () => {
    const input = structuredClone(early);
    const a = buildWhoAmIRound({ creatures: input, random: seeded(7) });
    expect(buildWhoAmIRound({ creatures: input, random: seeded(7) })).toEqual(a);
    expect(input).toEqual(early);
    const positions = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const r = buildWhoAmIRound({ creatures: early, random: seeded(seed) });
      if (r.ok) positions.add(r.choices.findIndex((c) => c.id === r.targetId));
    }
    expect(positions.size).toBeGreaterThan(1);
  });

  it("clamps choiceCount to 2-4 and to availability", () => {
    const count = (n: number, creatures = early) => {
      const r = buildWhoAmIRound({ creatures, choiceCount: n, random: seeded(3) });
      return r.ok ? r.choices.length : r.reason;
    };
    expect(count(1)).toBe(2);
    expect(count(3)).toBe(3);
    expect(count(9)).toBe(4);
    expect(count(4, early.slice(0, 3))).toBe(3);
  });

  it("refuses with too few finds, counting locked, unillustrated and duplicate-art ones out", () => {
    expect(buildWhoAmIRound({ creatures: [] })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: early.slice(0, 1) })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: early.slice(0, 2), lockedIds: [early[1]!.id] })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: [early[0]!, { ...early[1]!, art: null }] })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: [early[0]!, { ...early[1]!, art: early[0]!.art }] })).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("never offers locked creatures or two choices with one picture", () => {
    const locked = early[0]!.id;
    const dup = { id: "creature.mosshorn", name: "Mosshorn", art: early[1]!.art };
    for (let seed = 1; seed <= 30; seed++) {
      const r = buildWhoAmIRound({ creatures: [...early, dup], lockedIds: [locked], random: seeded(seed) });
      if (!r.ok) throw new Error("expected a round");
      expect(r.choices.map((c) => c.id)).not.toContain(locked);
      expect(r.choices.map((c) => c.id)).not.toContain(dup.id);
      expect(r.targetId).not.toBe(locked);
    }
  });

  it("never targets a creature with no usable clues, but may offer it as a choice", () => {
    const stranger: WhoAmICreature = { id: "creature.mire_mimic", name: "Mire Mimic", art: "/a.webp" };
    const clues = { "creature.cinder_wolf": ["Lean and warm."], "creature.mire_mimic": ["I am a mire mimic."] };
    const creatures = [early[1]!, stranger];
    for (let seed = 1; seed <= 10; seed++) {
      const r = buildWhoAmIRound({ creatures, clues, random: seeded(seed) });
      if (!r.ok) throw new Error("expected a round");
      expect(r.targetId).toBe("creature.cinder_wolf");
      expect(r.choices.map((c) => c.id).sort()).toEqual(["creature.cinder_wolf", "creature.mire_mimic"]);
    }
    expect(buildWhoAmIRound({ creatures: [stranger, { ...early[0]!, id: "creature.x" }], clues })).toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("drops name-leaking clues and skips ambiguous targets", () => {
    const [a, b, c] = early as [WhoAmICreature, WhoAmICreature, WhoAmICreature];
    const leaky = buildWhoAmIRound({ creatures: [a, b], clues: { [a.id]: ["A Bone Crawler!", "Pale and shelled."] } });
    expect(leaky).toMatchObject({ ok: true, targetId: a.id, clues: ["Pale and shelled."] });
    const shared = { [a.id]: ["Same."], [b.id]: ["Same."], [c.id]: ["Only mine."] };
    for (let seed = 1; seed <= 10; seed++) {
      expect(buildWhoAmIRound({ creatures: [a, b, c], clues: shared, random: seeded(seed) })).toMatchObject({ targetId: c.id });
    }
    expect(buildWhoAmIRound({ creatures: [a, b], clues: { [a.id]: ["Same."], [b.id]: ["Same."] } })).toEqual({ ok: false, reason: "ambiguous" });
  });
});
