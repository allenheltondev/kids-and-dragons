/**
 * "Who Am I?" clues and rounds (#808): the authored clues against the real
 * Field Guide, playable early rounds, and the refusals (duplicate art, too few
 * finds, locked, unsupported and ambiguous creatures) under seeded randomness.
 */

import { describe, expect, it } from "vitest";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import guideJson from "../../../../content/field-guide.json";
import assetLock from "../../../../assets.lock.json";
import { campGameCatalog } from "./camp-game-catalog";
import { WHO_AM_I_CLUES, buildWhoAmIRound, validateWhoAmIClues } from "./who-am-i";

const guide = guideJson as unknown as FieldGuide;
const guideCreatures = Object.values(guide.entries).filter((e) => e.category === "creatures");
const namesById = Object.fromEntries(guideCreatures.map((e) => [e.id, e.title]));

const EARLY = [
  "creature.bone_crawler",
  "creature.cinder_wolf",
  "creature.cloud_whale",
  "creature.embermoth",
  "creature.jackalope",
];

/** A small seeded generator (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

const creature = (key: string, art: string | null = `/art/${key}.webp`) => ({
  id: `creature.${key}`,
  name: key.toUpperCase(),
  art,
});
/** Clues that name nothing, one per creature. */
const plain: Record<string, string[]> = {
  "creature.ant": ["I march in a line."],
  "creature.bee": ["I visit flowers."],
  "creature.cat": ["I nap in sunshine."],
  "creature.dog": ["I fetch sticks."],
  "creature.eel": ["I hide in weeds."],
};
const five = ["ant", "bee", "cat", "dog", "eel"].map((key) => creature(key));

/** The catalog's creatures for a household that found these, in this order. */
function found(ids: readonly string[]) {
  const fieldGuide = Object.fromEntries(
    ids.map((id, i) => [id, { firstFoundBy: "p1", foundAt: `2026-01-0${i + 1}T00:00:00Z` }]),
  );
  return campGameCatalog({ fieldGuide } as unknown as JournalResponse, { fieldGuide: guide }).creatures;
}

describe("Who Am I? authored clues (#808)", () => {
  it("covers the early discoveries and at least eight creatures, all valid against the Field Guide", () => {
    expect(Object.keys(WHO_AM_I_CLUES)).toEqual(expect.arrayContaining(EARLY));
    expect(Object.keys(WHO_AM_I_CLUES).length).toBeGreaterThanOrEqual(8);
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, namesById)).toEqual({ ok: true, errors: [] });
    expect(validateWhoAmIClues()).toEqual({ ok: true, errors: [] });
  });

  it("points only at illustrated creatures whose art the asset store holds", () => {
    const files = assetLock.files as Record<string, unknown>;
    for (const id of Object.keys(WHO_AM_I_CLUES)) {
      const art = guide.entries[id]?.art;
      expect(art, id).toBeTruthy();
      expect(files[art!.replace(/^\//, "")], id).toBeDefined();
    }
  });

  it("names no people, place or character from the guide", () => {
    const titles = Object.values(guide.entries)
      .filter((e) => e.category !== "creatures")
      .map((e) => e.title.replace(/^The\s+/i, "").toLowerCase());
    for (const text of Object.values(WHO_AM_I_CLUES).flat()) {
      for (const title of titles) {
        expect(text.toLowerCase(), title).not.toMatch(new RegExp(`\\b${title}(s|es)?\\b`));
      }
    }
  });

  it("reports each kind of bad reference and clue", () => {
    const names = { "creature.cloud_whale": "Cloud Whale", "creature.jackalope": "Jackalope" };
    const { ok, errors } = validateWhoAmIClues(
      {
        "creature.cloud_whale": ["I float like clouds.", "Jackalopes chase me.", " ", "Same.", "same"],
        "creature.jackalope": ["Same!"],
        "creature.nobody": [],
      },
      names,
    );
    expect(ok).toBe(false);
    expect(errors).toEqual(
      expect.arrayContaining([
        { code: "name-leak", creatureId: "creature.cloud_whale" },
        { code: "names-other-creature", creatureId: "creature.cloud_whale" },
        { code: "empty-clue", creatureId: "creature.cloud_whale" },
        { code: "duplicate-clue", creatureId: "creature.cloud_whale" },
        { code: "shared-clue", creatureId: "creature.cloud_whale" },
        { code: "shared-clue", creatureId: "creature.jackalope" },
        { code: "unknown-creature", creatureId: "creature.nobody" },
        { code: "no-clues", creatureId: "creature.nobody" },
      ]),
    );
    expect(validateWhoAmIClues({ "creature.cinder_wolf": ["Wolves howl."] }).errors).toEqual([
      { code: "name-leak", creatureId: "creature.cinder_wolf" },
    ]);
  });
});

describe("buildWhoAmIRound (#808)", () => {
  it("plays fair rounds from the early discoveries, each of them the answer in turn", () => {
    const creatures = found(EARLY);
    const answers = new Set<string>();
    for (const seed of SEEDS) {
      const round = buildWhoAmIRound({ creatures, random: seeded(seed) });
      if (!round.ok) throw new Error(round.reason);
      answers.add(round.targetId);
      expect(round.choices).toHaveLength(4);
      expect(round.choices.filter((c) => c.id === round.targetId)).toHaveLength(1);
      expect(new Set(round.choices.map((c) => c.art)).size).toBe(4);
      expect(round.clues).toEqual(WHO_AM_I_CLUES[round.targetId]);
    }
    expect([...answers].sort()).toEqual(EARLY);
  });

  it("is playable with just two finds", () => {
    const round = buildWhoAmIRound({ creatures: found(EARLY.slice(0, 2)), random: seeded(1) });
    expect(round.ok && round.choices.map((c) => c.id).sort()).toEqual(EARLY.slice(0, 2));
  });

  it("holds the choice count to two through four and to the finds there are", () => {
    const size = (choiceCount: number, creatures = five) => {
      const round = buildWhoAmIRound({ creatures, clues: plain, choiceCount, random: seeded(3) });
      return round.ok ? round.choices.length : 0;
    };
    expect([0, 1, 2, 3, 4, 9, 2.9, Number.NaN, Infinity].map((n) => size(n))).toEqual([2, 2, 2, 3, 4, 4, 2, 4, 4]);
    expect(size(4, five.slice(0, 3))).toBe(3);
  });

  it("repeats under the same randomness and moves the answer between seeds", () => {
    const build = (seed: number) => buildWhoAmIRound({ creatures: five, clues: plain, random: seeded(seed) });
    const positions = new Set<number>();
    for (const seed of SEEDS) {
      const round = build(seed);
      expect(build(seed)).toEqual(round);
      if (!round.ok) throw new Error(round.reason);
      positions.add(round.choices.findIndex((c) => c.id === round.targetId));
    }
    expect([...positions].sort()).toEqual([0, 1, 2, 3]);
    // The ends of the range, and past it, still deal a whole round.
    for (const value of [0, 0.999999, 1, -1, Number.NaN]) {
      const round = buildWhoAmIRound({ creatures: five, clues: plain, random: () => value });
      expect(round.ok && new Set(round.choices.map((c) => c.id)).size).toBe(4);
    }
  });

  it("refuses too few finds, counting only distinct illustrated unlocked creatures", () => {
    const tooFew = { ok: false, reason: "too-few-finds" };
    expect(buildWhoAmIRound({ creatures: [] })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: found(EARLY.slice(0, 1)) })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: [creature("ant"), creature("bee", null)], clues: plain })).toEqual(tooFew);
    expect(
      buildWhoAmIRound({ creatures: [creature("ant", "/same.webp"), creature("bee", "/same.webp")], clues: plain }),
    ).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: [creature("ant"), creature("ant", "/other.webp")], clues: plain })).toEqual(tooFew);
    expect(
      buildWhoAmIRound({ creatures: five.slice(0, 2), clues: plain, lockedIds: ["creature.bee"] }),
    ).toEqual(tooFew);
  });

  it("never deals a duplicate picture or a locked creature", () => {
    const creatures = [creature("ant", "/same.webp"), creature("bee", "/same.webp"), ...five.slice(2)];
    for (const seed of SEEDS) {
      const round = buildWhoAmIRound({
        creatures,
        clues: plain,
        lockedIds: new Set(["creature.cat"]),
        random: seeded(seed),
      });
      if (!round.ok) throw new Error(round.reason);
      expect(round.choices.map((c) => c.id).sort()).toEqual(["creature.ant", "creature.dog", "creature.eel"]);
      expect(round.targetId).not.toBe("creature.cat");
    }
  });

  it("offers an unsupported creature as a picture but never as the answer", () => {
    const clues = { "creature.ant": plain["creature.ant"]!, "creature.bee": ["", "A BEE says buzz."] };
    for (const seed of SEEDS) {
      const round = buildWhoAmIRound({ creatures: five.slice(0, 3), clues, random: seeded(seed) });
      expect(round.ok && round.targetId).toBe("creature.ant");
    }
    expect(buildWhoAmIRound({ creatures: five.slice(1, 3), clues })).toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("drops clues that leak a name", () => {
    const creatures = [creature("ant"), creature("bee")];
    const clues = { "creature.ant": ["Ants like me.", "I hum like a bee.", "I march in a line."] };
    const round = buildWhoAmIRound({ creatures, clues, random: seeded(1) });
    expect(round.ok && round.clues).toEqual(["I march in a line."]);
  });

  it("never shows a shared clue, and refuses when no answer is fair", () => {
    const creatures = five.slice(0, 3);
    const clues: Record<string, string[]> = {
      "creature.ant": ["I am small."],
      "creature.bee": ["i am SMALL"],
      "creature.cat": ["I nap in sunshine."],
    };
    for (const seed of SEEDS) {
      const round = buildWhoAmIRound({ creatures, clues, random: seeded(seed) });
      expect(round.ok && round.targetId).toBe("creature.cat");
    }
    expect(buildWhoAmIRound({ creatures: creatures.slice(0, 2), clues })).toEqual({ ok: false, reason: "ambiguous" });

    // With a clue of its own, a creature is shown by that one alone.
    const mixed = { "creature.ant": ["I am small.", "I march in a line."], "creature.bee": ["I am small."] };
    const round = buildWhoAmIRound({ creatures: creatures.slice(0, 2), clues: mixed });
    expect(round.ok && [round.targetId, round.clues]).toEqual(["creature.ant", ["I march in a line."]]);

    // A creature that is locked out shares nothing.
    const unlocked = buildWhoAmIRound({ creatures, clues, lockedIds: ["creature.bee"], random: () => 0 });
    expect(unlocked.ok && unlocked.targetId).toBe("creature.ant");
  });

  it("leaves its inputs unchanged", () => {
    const creatures = five.map((c) => ({ ...c }));
    creatures.forEach(Object.freeze);
    const clues = structuredClone(plain);
    const lockedIds = ["creature.eel"];
    const before = JSON.stringify([creatures, clues, lockedIds]);
    const round = buildWhoAmIRound({ creatures: Object.freeze(creatures), clues, lockedIds, random: seeded(2) });
    if (!round.ok) throw new Error(round.reason);
    round.clues.push("changed");
    round.choices[0]!.id = "changed";
    expect(JSON.stringify([creatures, clues, lockedIds])).toBe(before);
  });
});
