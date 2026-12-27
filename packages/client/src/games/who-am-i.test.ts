/**
 * Who Am I? (#808): the curated clues hold against the real Field Guide, and a
 * round is fair: discovered, illustrated, unlocked creatures and one answer.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import real from "../../../../content/field-guide.json";
import { campGameCatalog } from "./camp-game-catalog";
import {
  buildWhoAmIRound,
  validateWhoAmIClues,
  WHO_AM_I_CLUES,
  type WhoAmICreature,
  type WhoAmIRound,
  type WhoAmIRoundOptions,
} from "./who-am-i";

const guide = real as unknown as FieldGuide;
const creatureNames = Object.fromEntries(
  Object.values(guide.entries)
    .filter((entry) => entry.category === "creatures")
    .map((entry) => [entry.id, entry.title]),
);

const EARLY = [
  "creature.bone_crawler",
  "creature.cinder_wolf",
  "creature.cloud_whale",
  "creature.embermoth",
  "creature.jackalope",
];

/** A seeded generator (mulberry32), so a round can be replayed. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const creature = (id: string, art: string | null = `/${id}.png`): WhoAmICreature => ({
  id: `creature.${id}`,
  name: id,
  art,
});
const few = [creature("aa"), creature("bb"), creature("cc"), creature("dd"), creature("ee")];
const fewClues = Object.fromEntries(few.map((c, i) => [c.id, [`Clue number ${i}.`]]));

function played(options: WhoAmIRoundOptions): Extract<WhoAmIRound, { ok: true }> {
  const round = buildWhoAmIRound(options);
  if (!round.ok) throw new Error(`refused: ${round.reason}`);
  return round;
}
const ids = (round: Extract<WhoAmIRound, { ok: true }>) => round.choices.map((c) => c.id);

describe("WHO_AM_I_CLUES (#808)", () => {
  it("refers only to illustrated Field Guide creatures that canon declares", () => {
    const canon = readFileSync(new URL("../../../../canon/creatures.yaml", import.meta.url), "utf8");
    expect(Object.keys(WHO_AM_I_CLUES).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(WHO_AM_I_CLUES)).toEqual(expect.arrayContaining(EARLY));
    for (const id of Object.keys(WHO_AM_I_CLUES)) {
      expect(creatureNames[id], id).toBeDefined();
      expect(guide.entries[id]?.art, id).toBeTruthy();
      expect(canon, id).toContain(`- id: ${id}\n`);
    }
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, creatureNames)).toEqual({ ok: true, errors: [] });
    expect(validateWhoAmIClues()).toEqual({ ok: true, errors: [] });
  });

  it("names no Field Guide page and no proper noun", () => {
    const titles = Object.values(guide.entries).map((entry) => entry.title.toLowerCase());
    for (const [id, clues] of Object.entries(WHO_AM_I_CLUES)) {
      expect(clues.length, id).toBeGreaterThanOrEqual(2);
      for (const clue of clues) {
        for (const title of titles) {
          expect(clue.toLowerCase(), `${id}: ${title}`).not.toMatch(new RegExp(`\\b${title}s?\\b`));
        }
        // Only a sentence's first word and "I" are capitalized.
        expect(clue.slice(1).replace(/\bI\b/g, ""), clue).not.toMatch(/\p{Lu}/u);
      }
    }
  });

  it("does not say half of a joined-up name either", () => {
    const halves: Record<string, RegExp> = {
      "creature.embermoth": /ember|moth/i,
      "creature.jackalope": /jack|lope/i,
      "creature.mosshorn": /moss|horn/i,
      "creature.snowhorn_goat": /snow|horn/i,
      "creature.reefglider": /reef|glid/i,
      "creature.glassback_crab": /glassback/i,
    };
    for (const [id, pattern] of Object.entries(halves)) {
      for (const clue of WHO_AM_I_CLUES[id]!) expect(clue, id).not.toMatch(pattern);
    }
  });
});

describe("validateWhoAmIClues (#808)", () => {
  it("reports each kind of fault against its creature", () => {
    const result = validateWhoAmIClues(
      {
        "creature.cloud_whale": ["I float like clouds."],
        "creature.cinder_wolf": ["Many wolves.", "Same clue.", "same  clue"],
        "creature.embermoth": [],
        "creature.jackalope": ["  ", "A clue for two."],
        "creature.nobody": ["A clue for two!"],
      },
      creatureNames,
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        { code: "name-leak", creatureId: "creature.cloud_whale" },
        { code: "name-leak", creatureId: "creature.cinder_wolf" },
        { code: "duplicate-clue", creatureId: "creature.cinder_wolf" },
        { code: "no-clues", creatureId: "creature.embermoth" },
        { code: "empty-clue", creatureId: "creature.jackalope" },
        { code: "unknown-creature", creatureId: "creature.nobody" },
        { code: "shared-clue", creatureId: "creature.jackalope" },
        { code: "shared-clue", creatureId: "creature.nobody" },
      ]),
    );
    expect(result.errors).toHaveLength(8);
  });
});

describe("buildWhoAmIRound (#808)", () => {
  it("plays rounds from a household's early discoveries", () => {
    const snapshot = {
      fieldGuide: Object.fromEntries(
        EARLY.map((id, i) => [id, { firstFoundBy: "p1", foundAt: `2026-01-0${i + 1}T00:00:00Z` }]),
      ),
    } as unknown as JournalResponse;
    const creatures = campGameCatalog(snapshot, { fieldGuide: guide }).creatures;
    const targets = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      const round = played({ creatures, random: seeded(seed) });
      targets.add(round.targetId);
      expect(round.clues).toEqual(WHO_AM_I_CLUES[round.targetId]);
      expect(round.choices).toHaveLength(4);
      expect(new Set(ids(round)).size).toBe(4);
      expect(new Set(round.choices.map((c) => c.art)).size).toBe(4);
      expect(ids(round).filter((id) => id === round.targetId)).toHaveLength(1);
      expect(ids(round).every((id) => EARLY.includes(id))).toBe(true);
    }
    expect([...targets].sort()).toEqual(EARLY);
    // The first two finds are already a round.
    expect(played({ creatures: creatures.slice(0, 2), random: seeded(1) }).choices).toHaveLength(2);
  });

  it("shows one of two creatures sharing a picture, and never one without a picture", () => {
    const creatures = [creature("aa", "/same.png"), creature("bb", "/same.png"), creature("cc"), creature("dd", null)];
    for (let seed = 0; seed < 30; seed++) {
      const round = played({ creatures, clues: fewClues, random: seeded(seed) });
      expect(ids(round).sort()).toEqual(["creature.aa", "creature.cc"]);
    }
    const sameArt = [creature("aa", "/same.png"), creature("bb", "/same.png")];
    expect(buildWhoAmIRound({ creatures: sameArt, clues: fewClues })).toEqual({ ok: false, reason: "too-few-finds" });
    // A creature listed twice is still one find.
    expect(buildWhoAmIRound({ creatures: [few[0]!, few[0]!], clues: fewClues })).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("refuses too few finds", () => {
    for (const creatures of [[], [few[0]!], [few[0]!, creature("bb", null)]]) {
      expect(buildWhoAmIRound({ creatures, clues: fewClues })).toEqual({ ok: false, reason: "too-few-finds" });
    }
  });

  it("never shows a locked creature", () => {
    const lockedIds = new Set(["creature.aa", "creature.bb"]);
    for (let seed = 0; seed < 50; seed++) {
      const round = played({ creatures: few, clues: fewClues, lockedIds, random: seeded(seed) });
      expect(ids(round).sort()).toEqual(["creature.cc", "creature.dd", "creature.ee"]);
      expect(lockedIds.has(round.targetId)).toBe(false);
    }
    expect(buildWhoAmIRound({ creatures: few, clues: fewClues, lockedIds: few.slice(1).map((c) => c.id) })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
  });

  it("only asks about a creature with a usable clue", () => {
    const clues = { "creature.aa": ["The aa says hello."], "creature.bb": ["I hop."], "creature.cc": [] };
    for (let seed = 0; seed < 30; seed++) {
      const round = played({ creatures: few, clues, random: seeded(seed) });
      expect(round.targetId).toBe("creature.bb");
    }
    expect(buildWhoAmIRound({ creatures: [few[0]!, few[2]!], clues })).toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("drops a clue that says the name and keeps the rest", () => {
    const clues = { "creature.aa": ["I am an aa.", "I hop."] };
    expect(played({ creatures: few.slice(0, 2), clues }).clues).toEqual(["I hop."]);
  });

  it("skips a target whose clue also fits another creature in the pool", () => {
    const clues = { "creature.aa": ["I hop."], "creature.bb": ["i hop", "I swim."], "creature.cc": ["I fly."] };
    for (let seed = 0; seed < 30; seed++) {
      expect(played({ creatures: few, clues, random: seeded(seed) }).targetId).toBe("creature.cc");
    }
    expect(buildWhoAmIRound({ creatures: few.slice(0, 2), clues })).toEqual({ ok: false, reason: "ambiguous" });
    // A locked creature cannot be confused with anyone.
    expect(played({ creatures: few, clues, lockedIds: ["creature.bb"], random: seeded(2) }).ok).toBe(true);
    expect(played({ creatures: [few[0]!, few[3]!], clues }).targetId).toBe("creature.aa");
  });

  it("keeps the number of choices between two and four, and within the finds", () => {
    const count = (choiceCount: number, creatures = few) =>
      played({ creatures, clues: fewClues, choiceCount, random: seeded(3) }).choices.length;
    expect([0, 1, 2, 3, 4, 9].map((n) => count(n))).toEqual([2, 2, 2, 3, 4, 4]);
    expect(count(Number.NaN)).toBe(4);
    expect(count(4, few.slice(0, 3))).toBe(3);
  });

  it("orders choices by the injected randomness", () => {
    const build = (seed: number) => played({ creatures: few, clues: fewClues, random: seeded(seed) });
    const places = new Set<number>();
    for (let seed = 0; seed < 100; seed++) {
      const round = build(seed);
      expect(build(seed)).toEqual(round);
      places.add(ids(round).indexOf(round.targetId));
    }
    expect([...places].sort()).toEqual([0, 1, 2, 3]);
    // The ends of the range stay in bounds.
    for (const value of [0, 0.999999, 1]) {
      expect(played({ creatures: few, clues: fewClues, random: () => value }).choices.every(Boolean)).toBe(true);
    }
  });

  it("leaves its input unchanged and hands back copies", () => {
    const input = { creatures: structuredClone(few), clues: structuredClone(fewClues), lockedIds: ["creature.ee"] };
    const before = JSON.stringify(input);
    const round = played({ ...input, random: seeded(4) });
    round.clues.push("x");
    round.choices[0]!.name = "changed";
    expect(JSON.stringify(input)).toBe(before);
  });
});
