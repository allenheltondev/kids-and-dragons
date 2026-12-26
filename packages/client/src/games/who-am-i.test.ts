/**
 * "Who Am I?" clues and answer sets (#808): the authored clues against the
 * real Field Guide, playable rounds from the early finds, and every reason a
 * creature is left out, with controlled randomness.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { makeRng, type FieldGuide, type JournalResponse } from "@kad/shared";
import { campGameCatalog } from "./camp-game-catalog";
import { buildWhoAmIRound, validateWhoAmIClues, WHO_AM_I_CLUES, type WhoAmICreature } from "./who-am-i";

const readJson = (path: string) => JSON.parse(readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8"));
const guide = readJson("content/field-guide.json") as FieldGuide;
const namesById = Object.fromEntries(
  Object.values(guide.entries)
    .filter((e) => e.category === "creatures")
    .map((e) => [e.id, e.title]),
);

/** The creatures a household meets first. */
const EARLY = [
  "creature.bone_crawler",
  "creature.cinder_wolf",
  "creature.cloud_whale",
  "creature.embermoth",
  "creature.jackalope",
];

/** A random source that reads the same way every time for a seed. */
const seeded = (seed: number) => {
  const rng = makeRng(seed);
  return () => rng.next();
};

const creature = (id: string, art: string | null = `/assets/${id}.webp`): WhoAmICreature => ({
  id: `creature.${id}`,
  name: id,
  art,
});

const CLUES = {
  "creature.ant": ["I carry crumbs."],
  "creature.bee": ["I make honey."],
  "creature.cat": ["I purr."],
  "creature.dog": ["I fetch sticks."],
  "creature.elk": ["I have tall antlers."],
};
const FIVE = ["ant", "bee", "cat", "dog", "elk"].map((id) => creature(id));

/** A round that must have been dealt. */
function deal<T extends WhoAmICreature>(options: Parameters<typeof buildWhoAmIRound<T>>[0]) {
  const round = buildWhoAmIRound(options);
  if (!round.ok) throw new Error(`no round: ${round.reason}`);
  return round;
}

describe("the authored Who Am I clues (#808)", () => {
  it("pass validation against the Field Guide's creatures", () => {
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, namesById)).toEqual({ ok: true, errors: [] });
    expect(validateWhoAmIClues()).toEqual({ ok: true, errors: [] });
  });

  it("cover the early finds and at least eight creatures, each with a stored picture", () => {
    const ids = Object.keys(WHO_AM_I_CLUES);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    expect(ids).toEqual(expect.arrayContaining(EARLY));
    const lock = readFileSync(new URL("../../../../assets.lock.json", import.meta.url), "utf8");
    for (const id of ids) {
      const entry = guide.entries[id];
      expect(entry?.category, id).toBe("creatures");
      expect(lock, id).toContain(`"${entry!.art!.slice(1)}"`);
    }
  });

  it("name no Field Guide page: no creature, person or place", () => {
    const titles = Object.values(guide.entries).map((e) => e.title.replace(/^The /, "").toLowerCase());
    for (const [id, clues] of Object.entries(WHO_AM_I_CLUES)) {
      for (const clue of clues) {
        const named = titles.filter((title) => new RegExp(`\\b${title}(s|es)?\\b`, "i").test(clue));
        expect(named, `${id}: ${clue}`).toEqual([]);
      }
    }
  });

  it("deal playable rounds for each early find from the saved book alone", () => {
    const book = {
      fieldGuide: Object.fromEntries(EARLY.map((id) => [id, { firstFoundBy: "p1", foundAt: "2026-01-01T00:00:00Z" }])),
    } as unknown as JournalResponse;
    const { creatures } = campGameCatalog(book, { fieldGuide: guide });
    const answered = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const round = deal({ creatures, random: seeded(seed) });
      expect(round.choices).toHaveLength(4);
      expect(round.choices.filter((c) => c.id === round.targetId)).toHaveLength(1);
      expect(round.choices.every((c) => EARLY.includes(c.id) && c.art)).toBe(true);
      expect(new Set(round.choices.map((c) => c.art)).size).toBe(4);
      expect(round.clues).toEqual(WHO_AM_I_CLUES[round.targetId]);
      answered.add(round.targetId);
    }
    expect([...answered].sort()).toEqual(EARLY);
  });
});

describe("buildWhoAmIRound (#808)", () => {
  it("is the same round for the same randomness, and moves the answer between places", () => {
    const places = new Set<number>();
    for (let seed = 0; seed < 60; seed++) {
      const round = deal({ creatures: FIVE, clues: CLUES, random: seeded(seed) });
      expect(deal({ creatures: FIVE, clues: CLUES, random: seeded(seed) })).toEqual(round);
      places.add(round.choices.findIndex((c) => c.id === round.targetId));
    }
    expect([...places].sort()).toEqual([0, 1, 2, 3]);
  });

  it("holds at the ends of the random range", () => {
    for (const value of [0, 0.999999, 1]) {
      const round = deal({ creatures: FIVE, clues: CLUES, random: () => value });
      expect(new Set(round.choices.map((c) => c.id)).size).toBe(4);
      expect(round.choices.map((c) => c.id)).toContain(round.targetId);
    }
  });

  it("offers two to four choices, never more than have been found", () => {
    const size = (choiceCount: number | undefined, creatures = FIVE) =>
      deal({ creatures, clues: CLUES, choiceCount, random: seeded(1) }).choices.length;
    expect([undefined, -1, 0, 1, 2, 3, 3.9, 4, 9, Infinity, Number.NaN].map((n) => size(n))).toEqual([
      4, 2, 2, 2, 2, 3, 3, 4, 4, 4, 4,
    ]);
    expect(size(4, FIVE.slice(0, 2))).toBe(2);
    expect(size(4, FIVE.slice(0, 3))).toBe(3);
  });

  it("refuses with too few finds: none, one, or only one that can be shown", () => {
    const tooFew = { ok: false, reason: "too-few-finds" };
    expect(buildWhoAmIRound({ creatures: [], clues: CLUES })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: [creature("ant")], clues: CLUES })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: [creature("ant"), creature("bee", null)], clues: CLUES })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: FIVE.slice(0, 2), clues: CLUES, lockedIds: ["creature.bee"] })).toEqual(tooFew);
    expect(buildWhoAmIRound({ creatures: [creature("ant"), creature("ant", "/b.webp")], clues: CLUES })).toEqual(tooFew);
  });

  it("never shows a second entry with the same picture", () => {
    const creatures = [creature("ant", "/same.webp"), creature("bee", "/same.webp"), creature("cat"), creature("dog")];
    for (let seed = 0; seed < 40; seed++) {
      const round = deal({ creatures, clues: CLUES, random: seeded(seed) });
      expect(round.choices.map((c) => c.id).sort()).toEqual(["creature.ant", "creature.cat", "creature.dog"]);
    }
    expect(buildWhoAmIRound({ creatures: creatures.slice(0, 2), clues: CLUES })).toEqual({
      ok: false,
      reason: "too-few-finds",
    });
  });

  it("never shows a locked or undiscovered creature", () => {
    for (let seed = 0; seed < 40; seed++) {
      const round = deal({
        creatures: FIVE.slice(0, 4),
        clues: CLUES,
        lockedIds: new Set(["creature.ant"]),
        random: seeded(seed),
      });
      // Elk has clues but was never found.
      expect(round.choices.map((c) => c.id).sort()).toEqual(["creature.bee", "creature.cat", "creature.dog"]);
      expect(round.targetId).not.toBe("creature.ant");
    }
  });

  it("asks only about creatures with usable clues; the rest may be wrong choices", () => {
    const creatures = [creature("ant"), creature("yak")];
    for (let seed = 0; seed < 20; seed++) {
      const round = deal({ creatures, clues: CLUES, random: seeded(seed) });
      expect(round.targetId).toBe("creature.ant");
      expect(round.choices).toHaveLength(2);
    }
    const none = { ok: false, reason: "no-supported-target" };
    expect(buildWhoAmIRound({ creatures: [creature("yak"), creature("emu")], clues: CLUES })).toEqual(none);
    const unusable = { "creature.yak": [], "creature.emu": ["  ", "Emus run fast."] };
    expect(buildWhoAmIRound({ creatures: [creature("yak"), creature("emu")], clues: unusable })).toEqual(none);
  });

  it("drops a clue that says part of the answer's name", () => {
    const creatures: WhoAmICreature[] = [
      { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/a.webp" },
      { id: "creature.embermoth", name: "Embermoth", art: "/b.webp" },
    ];
    const clues = {
      "creature.cinder_wolf": ["Wolves like me.", "I leave CINDERS behind.", "I howl."],
      "creature.embermoth": ["I am a moth.", "I glow like an ember."],
    };
    const round = deal({ creatures, clues, random: seeded(3) });
    expect(round.targetId).toBe("creature.cinder_wolf");
    expect(round.clues).toEqual(["I howl."]);
  });

  it("skips an answer whose clues all describe another choice too", () => {
    const creatures = [creature("ant"), creature("bee"), creature("cat")];
    const clues = {
      "creature.ant": ["I am small."],
      "creature.bee": ["i am SMALL"],
      "creature.cat": ["I purr."],
    };
    for (let seed = 0; seed < 20; seed++) {
      expect(deal({ creatures, clues, random: seeded(seed) }).targetId).toBe("creature.cat");
    }
    expect(buildWhoAmIRound({ creatures: creatures.slice(0, 2), clues })).toEqual({ ok: false, reason: "ambiguous" });
    // A locked or unfound twin is no choice, so it makes nothing ambiguous.
    const pair = [creature("ant"), creature("yak")];
    expect(deal({ creatures: pair, clues }).targetId).toBe("creature.ant");
    expect(deal({ creatures, clues, lockedIds: ["creature.bee"] }).ok).toBe(true);
    // One clue of its own is enough to tell it apart.
    const partly = { "creature.ant": ["I am small.", "I carry crumbs."], "creature.bee": ["I am small."] };
    expect(deal({ creatures: creatures.slice(0, 2), clues: partly }).targetId).toBe("creature.ant");
  });

  it("leaves its input unchanged, even through the round it returns", () => {
    const creatures = FIVE.map((c) => ({ ...c }));
    const clues = structuredClone(CLUES);
    const lockedIds = ["creature.elk"];
    const round = deal({ creatures, clues, lockedIds, random: seeded(2) });
    round.choices[0]!.name = "changed";
    round.clues.push("changed");
    expect(creatures).toEqual(FIVE);
    expect(clues).toEqual(CLUES);
    expect(lockedIds).toEqual(["creature.elk"]);
  });
});

describe("validateWhoAmIClues (#808)", () => {
  it("reports each problem against its creature", () => {
    const names = { "creature.ant": "Ant", "creature.bee": "Bee", "creature.cat": "Cat", "creature.dog": "Dog" };
    const result = validateWhoAmIClues(
      {
        "creature.ant": ["Ants march.", "I am small.", "I am small!"],
        "creature.bee": ["I am small.", " "],
        "creature.cat": [],
        "creature.gone": ["I left."],
      },
      names,
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { code: "name-leak", creatureId: "creature.ant" },
      { code: "duplicate-clue", creatureId: "creature.ant" },
      { code: "shared-clue", creatureId: "creature.ant" },
      { code: "shared-clue", creatureId: "creature.bee" },
      { code: "blank-clue", creatureId: "creature.bee" },
      { code: "no-clues", creatureId: "creature.cat" },
      { code: "unknown-creature", creatureId: "creature.gone" },
    ]);
  });

  it("reads names from the ids when given none", () => {
    expect(validateWhoAmIClues({ "creature.cloud_whale": ["A whale of a time."] }).errors).toEqual([
      { code: "name-leak", creatureId: "creature.cloud_whale" },
    ]);
  });
});
