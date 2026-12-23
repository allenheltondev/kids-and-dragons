/**
 * Who Am I? (#808): fair clues and answer sets. The curated clues are held
 * against the real Field Guide (every key a real creature, no clue naming
 * any creature), and the round builder is exercised with controlled
 * randomness: duplicate art, too few finds, locked creatures, ambiguous
 * sets and answer ordering.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FieldGuide } from "@kad/shared";
import {
  WHO_AM_I_CLUES,
  buildWhoAmIRound,
  validateWhoAmIClues,
  type WhoAmICreature,
} from "./who-am-i";

const guide = JSON.parse(
  readFileSync(new URL("../../../../content/field-guide.json", import.meta.url), "utf8"),
) as FieldGuide;

/** Real creature entries of the Field Guide, id -> title. */
const creatureNames: Record<string, string> = {};
const creatureArt: Record<string, string> = {};
for (const [id, entry] of Object.entries(guide.entries)) {
  if (entry.category !== "creatures") continue;
  creatureNames[id] = entry.title;
  if (entry.art) creatureArt[id] = entry.art;
}

/** The early discoveries the issue pins as the minimum playable set. */
const EARLY = [
  "creature.bone_crawler",
  "creature.cinder_wolf",
  "creature.cloud_whale",
  "creature.embermoth",
  "creature.jackalope",
];

function earlyCreatures(): WhoAmICreature[] {
  return EARLY.map((id) => ({
    id,
    name: creatureNames[id]!,
    art: creatureArt[id] ?? null,
  }));
}

/** Deterministic injected randomness (mulberry32), so ordering is testable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const creature = (id: string, name: string, art: string | null): WhoAmICreature => ({
  id,
  name,
  art,
});

describe("WHO_AM_I_CLUES content references (#808)", () => {
  it("covers at least eight real Field Guide creatures, including the early discoveries", () => {
    const ids = Object.keys(WHO_AM_I_CLUES);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    for (const id of EARLY) expect(WHO_AM_I_CLUES[id]?.length).toBeGreaterThan(0);
    for (const id of ids) {
      expect(guide.entries[id], `${id} must be a real Field Guide entry`).toBeDefined();
      expect(guide.entries[id]!.category).toBe("creatures");
    }
  });

  it("validates clean against the real creature names: no name leaks, no unknown ids", () => {
    const result = validateWhoAmIClues(WHO_AM_I_CLUES, creatureNames);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("shares no clue text between two curated creatures, so no curated target is ambiguous", () => {
    const seen = new Map<string, string>();
    for (const [id, list] of Object.entries(WHO_AM_I_CLUES)) {
      for (const clue of list) {
        const owner = seen.get(clue);
        expect(owner, `clue shared by ${owner} and ${id}: ${clue}`).toBeUndefined();
        seen.set(clue, id);
      }
    }
  });
});

describe("validateWhoAmIClues", () => {
  it("reports unknown creatures, empty lists, blank clues and name leaks", () => {
    const names = { "creature.a": "Bone Crawler", "creature.b": "Cinder Wolf" };
    expect(validateWhoAmIClues({ "creature.z": ["hi"] }, names)).toEqual({
      ok: false,
      errors: [{ code: "unknown-creature", creatureId: "creature.z" }],
    });
    expect(validateWhoAmIClues({ "creature.a": [] }, names)).toEqual({
      ok: false,
      errors: [{ code: "no-clues", creatureId: "creature.a" }],
    });
    expect(validateWhoAmIClues({ "creature.a": ["  "] }, names)).toEqual({
      ok: false,
      errors: [{ code: "empty-clue", creatureId: "creature.a" }],
    });
    // Its own name word, and another creature's name word, both leak.
    expect(validateWhoAmIClues({ "creature.a": ["A crawler at heart"] }, names)).toEqual({
      ok: false,
      errors: [{ code: "name-leak", creatureId: "creature.a" }],
    });
    expect(validateWhoAmIClues({ "creature.a": ["The wolf watches"] }, names)).toEqual({
      ok: false,
      errors: [{ code: "name-leak", creatureId: "creature.a" }],
    });
    expect(validateWhoAmIClues({ "creature.a": ["Howls at the mountain"] }, names)).toEqual({
      ok: true,
      errors: [],
    });
  });

  it("defaults to the curated clues and runs structural checks without names", () => {
    expect(validateWhoAmIClues().ok).toBe(true);
    expect(validateWhoAmIClues({ "creature.a": [""] }).errors).toEqual([
      { code: "empty-clue", creatureId: "creature.a" },
    ]);
  });
});

describe("buildWhoAmIRound (#808)", () => {
  it("deals a playable round from the early discoveries: 2-4 illustrated choices, one target", () => {
    const round = buildWhoAmIRound({ creatures: earlyCreatures(), random: seeded(7) });
    expect(round.ok).toBe(true);
    if (!round.ok) return;
    expect(round.choices.length).toBeGreaterThanOrEqual(2);
    expect(round.choices.length).toBeLessThanOrEqual(4);
    // Exactly one target, among the choices.
    expect(round.choices.filter((c) => c.id === round.targetId)).toHaveLength(1);
    // Every choice is illustrated, with distinct art.
    const arts = round.choices.map((c) => c.art);
    expect(arts.every((art) => typeof art === "string" && art.length > 0)).toBe(true);
    expect(new Set(arts).size).toBe(arts.length);
    // The clues are the target's own, and name no choice.
    expect(round.clues.length).toBeGreaterThanOrEqual(1);
    expect(round.clues).toEqual(WHO_AM_I_CLUES[round.targetId]);
    const choiceNameWords = new Set(
      round.choices.flatMap((c) =>
        c.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3),
      ),
    );
    for (const clue of round.clues) {
      for (const word of clue.toLowerCase().split(/[^a-z0-9]+/)) {
        expect(choiceNameWords.has(word), `clue names a choice: ${clue}`).toBe(false);
      }
    }
  });

  it("refuses too few finds: fewer than two eligible creatures", () => {
    expect(buildWhoAmIRound({ creatures: [], random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
    const one = earlyCreatures().slice(0, 1);
    expect(buildWhoAmIRound({ creatures: one, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
    // Unillustrated finds do not count toward the pool.
    const unillustrated = earlyCreatures().map((c) => ({ ...c, art: null }));
    expect(buildWhoAmIRound({ creatures: unillustrated, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
  });

  it("never deals duplicate art: two finds sharing one picture count once", () => {
    const creatures = [
      creature("creature.a", "Alpha", "/art/shared.webp"),
      creature("creature.b", "Beta", "/art/shared.webp"),
      creature("creature.c", "Gamma", "/art/c.webp"),
      creature("creature.d", "Delta", "/art/d.webp"),
    ];
    const clues = {
      "creature.a": ["clue a1", "clue a2"],
      "creature.b": ["clue b1"],
      "creature.c": ["clue c1"],
      "creature.d": ["clue d1"],
    };
    for (let seed = 1; seed <= 20; seed++) {
      const round = buildWhoAmIRound({ creatures, clues, random: seeded(seed) });
      expect(round.ok).toBe(true);
      if (!round.ok) continue;
      const ids = round.choices.map((c) => c.id);
      expect(ids).not.toContain("creature.b"); // second owner of the shared picture
      expect(new Set(round.choices.map((c) => c.art)).size).toBe(round.choices.length);
    }
    // With the duplicate collapsed, one find left is too few.
    const pair = [creatures[0]!, creatures[1]!];
    expect(buildWhoAmIRound({ creatures: pair, clues, random: seeded(1) })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
  });

  it("never deals locked creatures, as target or choice", () => {
    const creatures = earlyCreatures();
    const lockedIds = [creatures[0]!.id, creatures[1]!.id];
    for (let seed = 1; seed <= 20; seed++) {
      const round = buildWhoAmIRound({ creatures, lockedIds, random: seeded(seed) });
      expect(round.ok).toBe(true);
      if (!round.ok) continue;
      expect(round.choices.map((c) => c.id)).not.toContain(lockedIds[0]);
      expect(round.choices.map((c) => c.id)).not.toContain(lockedIds[1]);
      expect(round.targetId).not.toBe(lockedIds[0]);
      expect(round.targetId).not.toBe(lockedIds[1]);
    }
    // Locking every find leaves nothing to deal.
    expect(
      buildWhoAmIRound({
        creatures,
        lockedIds: creatures.map((c) => c.id),
        random: seeded(1),
      }),
    ).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("never targets a creature without usable clues", () => {
    const creatures = [
      creature("creature.unknown", "Mystery", "/art/m.webp"),
      creature("creature.also", "Unknown", "/art/u.webp"),
    ];
    expect(buildWhoAmIRound({ creatures, random: seeded(1) })).toEqual({
      ok: false,
      reason: "no-supported-target",
    });
    // A creature whose every clue leaks its name has no usable clues either.
    const named = [
      creature("creature.a", "Bone Crawler", "/art/a.webp"),
      creature("creature.b", "Cinder Wolf", "/art/b.webp"),
    ];
    const clues = {
      "creature.a": ["The bone crawler waits", "  "],
      "creature.b": ["Howls at the mountain"],
    };
    for (let seed = 1; seed <= 10; seed++) {
      const round = buildWhoAmIRound({ creatures: named, clues, random: seeded(seed) });
      expect(round.ok).toBe(true);
      if (!round.ok) continue;
      expect(round.targetId).toBe("creature.b");
      expect(round.clues).toEqual(["Howls at the mountain"]);
    }
  });

  it("drops name-leaking clues, including clues naming another choice", () => {
    const creatures = [
      creature("creature.a", "Bone Crawler", "/art/a.webp"),
      creature("creature.b", "Cinder Wolf", "/art/b.webp"),
      creature("creature.c", "Cloud Whale", "/art/c.webp"),
    ];
    const clues = {
      "creature.a": ["A crawler of the tideline", "The wolf is near", "Arranges pieces on the sand"],
      "creature.b": ["Howls at the mountain"],
      "creature.c": ["Sings near storms"],
    };
    const round = buildWhoAmIRound({
      creatures,
      clues,
      random: () => 0, // first fair target: creature.a
    });
    expect(round.ok).toBe(true);
    if (!round.ok) return;
    expect(round.targetId).toBe("creature.a");
    // Own name word and another choice's name word are both dropped.
    expect(round.clues).toEqual(["Arranges pieces on the sand"]);
  });

  it("skips ambiguous targets, and refuses when no fair target remains", () => {
    const creatures = [
      creature("creature.a", "Alpha", "/art/a.webp"),
      creature("creature.b", "Beta", "/art/b.webp"),
      creature("creature.c", "Gamma", "/art/c.webp"),
    ];
    // a and b claim the same clue text: both are ambiguous, c is fair.
    const shared = {
      "creature.a": ["glows faintly", "clue a"],
      "creature.b": ["glows faintly", "clue b"],
      "creature.c": ["clue c"],
    };
    for (let seed = 1; seed <= 10; seed++) {
      const round = buildWhoAmIRound({ creatures, clues: shared, random: seeded(seed) });
      expect(round.ok).toBe(true);
      if (!round.ok) continue;
      expect(round.targetId).toBe("creature.c");
    }
    // Every supported target ambiguous: refused, not dealt unfair.
    const all = {
      "creature.a": ["glows faintly"],
      "creature.b": ["glows faintly"],
      "creature.c": [],
    };
    expect(buildWhoAmIRound({ creatures, clues: all, random: seeded(1) })).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });

  it("clamps choiceCount to 2..4 and to availability", () => {
    const creatures = earlyCreatures();
    const count = (choiceCount: number, pool = creatures) => {
      const round = buildWhoAmIRound({ creatures: pool, choiceCount, random: seeded(3) });
      expect(round.ok).toBe(true);
      return round.ok ? round.choices.length : -1;
    };
    expect(count(1)).toBe(2);
    expect(count(2)).toBe(2);
    expect(count(3)).toBe(3);
    expect(count(4)).toBe(4);
    expect(count(9)).toBe(4);
    expect(count(3, creatures.slice(0, 2))).toBe(2); // availability wins
    expect(count(Number.NaN)).toBe(3); // not a number: the default
  });

  it("is deterministic under injected randomness, and the target position varies across seeds", () => {
    const creatures = earlyCreatures();
    const first = buildWhoAmIRound({ creatures, random: seeded(42) });
    const again = buildWhoAmIRound({ creatures, random: seeded(42) });
    expect(first).toEqual(again);

    const positions = new Set<number>();
    const targets = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const round = buildWhoAmIRound({ creatures, choiceCount: 4, random: seeded(seed) });
      expect(round.ok).toBe(true);
      if (!round.ok) continue;
      positions.add(round.choices.findIndex((c) => c.id === round.targetId));
      targets.add(round.targetId);
    }
    expect(positions.size).toBeGreaterThan(1);
    expect(targets.size).toBeGreaterThan(1);
  });

  it("reads its inputs, never mutates them", () => {
    const creatures = earlyCreatures();
    const clues = { "creature.bone_crawler": ["Override clue"] };
    const before = JSON.stringify({ creatures, clues, curated: WHO_AM_I_CLUES });
    const round = buildWhoAmIRound({ creatures, clues, random: seeded(5) });
    expect(round.ok).toBe(true);
    // Mutating the result must not reach the inputs either: choices are copies.
    if (round.ok) {
      round.choices.push(creature("creature.x", "X", "/art/x.webp"));
      round.clues.push("injected");
    }
    expect(JSON.stringify({ creatures, clues, curated: WHO_AM_I_CLUES })).toBe(before);
  });
});
