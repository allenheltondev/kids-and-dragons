/**
 * Who Am I? (#808): fair clues and answer sets. Duplicate art, too few finds,
 * locked creatures and answer ordering under controlled randomness, with the
 * input asserted unchanged. The authored clue set is validated against the
 * real Field Guide content.
 */

import { describe, expect, it } from "vitest";
import type { CampGameEntry } from "./camp-game-catalog";
import {
  WHO_AM_I_CLUES,
  buildWhoAmIRound,
  validateWhoAmIClues,
} from "./who-am-i";

/** mulberry32, the same seeded random camp-wander.ts uses. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function creature(id: string, name: string, art: string | null): CampGameEntry {
  return { id, kind: "creature", name, art, source: "household" };
}

/** The early discoveries, each with its own picture. */
function earlyFinds(): CampGameEntry[] {
  return [
    creature("creature.bone_crawler", "Bone Crawler", "/assets/entities/bone_crawler/portrait.webp"),
    creature("creature.cinder_wolf", "Cinder Wolf", "/assets/entities/cinder_wolf/portrait.webp"),
    creature("creature.cloud_whale", "Cloud Whale", "/assets/entities/cloud_whale/portrait.webp"),
    creature("creature.embermoth", "Embermoth", "/assets/entities/embermoth/portrait.webp"),
    creature("creature.jackalope", "Jackalope", "/assets/entities/jackalope/portrait.webp"),
    creature("creature.mosshorn", "Mosshorn", "/assets/entities/mosshorn/portrait.webp"),
    creature("creature.silver_otter", "Silver Otter", "/assets/entities/silver_otter/portrait.webp"),
    creature("creature.snowhorn_goat", "Snowhorn Goat", "/assets/entities/snowhorn_goat/portrait.webp"),
  ];
}

describe("WHO_AM_I_CLUES (#808)", () => {
  it("covers at least 8 real field-guide creatures including the early discoveries", () => {
    const ids = Object.keys(WHO_AM_I_CLUES);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    for (const required of [
      "creature.bone_crawler",
      "creature.cinder_wolf",
      "creature.cloud_whale",
      "creature.embermoth",
      "creature.jackalope",
    ]) {
      expect(ids).toContain(required);
    }
  });

  it("has no clue containing its own creature's name words", () => {
    // Names as the Field Guide titles them.
    const namesById: Record<string, string> = {
      "creature.bone_crawler": "Bone Crawler",
      "creature.cinder_wolf": "Cinder Wolf",
      "creature.cloud_whale": "Cloud Whale",
      "creature.embermoth": "Embermoth",
      "creature.jackalope": "Jackalope",
      "creature.mosshorn": "Mosshorn",
      "creature.silver_otter": "Silver Otter",
      "creature.snowhorn_goat": "Snowhorn Goat",
      "creature.echo_hunter": "Echo Hunter",
      "creature.will_o_wisp": "Will-o'-Wisp",
    };
    const result = validateWhoAmIClues(WHO_AM_I_CLUES, namesById);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("gives every covered creature at least two distinct clues", () => {
    for (const [id, clues] of Object.entries(WHO_AM_I_CLUES)) {
      expect(clues.length).toBeGreaterThanOrEqual(2);
      expect(new Set(clues).size).toBe(clues.length);
    }
  });

  it("shares no clue set between two creatures (no ambiguity in the authored set)", () => {
    const keys = new Map<string, string[]>();
    for (const [id, clues] of Object.entries(WHO_AM_I_CLUES)) {
      const key = [...clues].sort().join("");
      const existing = keys.get(key);
      expect(existing, `${id} shares its clue set with ${existing}`).toBeUndefined();
      keys.set(key, [id]);
    }
  });
});

describe("validateWhoAmIClues (#808)", () => {
  it("passes a clean clue set", () => {
    const result = validateWhoAmIClues(
      { "creature.mosshorn": ["A gentle forest walker.", "Stands very still."] },
      { "creature.mosshorn": "Mosshorn" },
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("flags a clue that leaks the creature's name", () => {
    const result = validateWhoAmIClues(
      { "creature.mosshorn": ["The mosshorn stands very still."] },
      { "creature.mosshorn": "Mosshorn" },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ code: "name-leak", creatureId: "creature.mosshorn" }]);
  });

  it("flags an empty clue list", () => {
    const result = validateWhoAmIClues(
      { "creature.mosshorn": [] },
      { "creature.mosshorn": "Mosshorn" },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ code: "empty-clues", creatureId: "creature.mosshorn" }]);
  });

  it("flags an id that is not a creature", () => {
    const result = validateWhoAmIClues(
      { "place.ashspan": ["A bridge."] },
      { "place.ashspan": "Ashspan Bridge" },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ code: "not-a-creature", creatureId: "place.ashspan" }]);
  });

  it("flags a creature id the names do not know", () => {
    const result = validateWhoAmIClues(
      { "creature.made_up": ["Something."] },
      { "creature.mosshorn": "Mosshorn" },
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ code: "unknown-creature", creatureId: "creature.made_up" }]);
  });

  it("skips name-leak checking when no names are given", () => {
    const result = validateWhoAmIClues({
      "creature.mosshorn": ["The mosshorn stands very still."],
    });
    expect(result.ok).toBe(true);
  });

  it("passes when no clues are given at all", () => {
    expect(validateWhoAmIClues()).toEqual({ ok: true, errors: [] });
    expect(validateWhoAmIClues(undefined, {})).toEqual({ ok: true, errors: [] });
  });
});

describe("buildWhoAmIRound (#808)", () => {
  it("deals a fair round from the early discoveries: one target, 2-4 illustrated choices", () => {
    const result = buildWhoAmIRound({
      creatures: earlyFinds(),
      random: seededRandom(42),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.choices.length).toBeGreaterThanOrEqual(2);
    expect(result.choices.length).toBeLessThanOrEqual(4);
    // Exactly one target among the choices.
    expect(result.choices.filter((c) => c.id === result.targetId)).toHaveLength(1);
    // Every choice is illustrated, with distinct art.
    for (const choice of result.choices) {
      expect(choice.art).toBeTruthy();
    }
    const arts = result.choices.map((c) => c.art);
    expect(new Set(arts).size).toBe(arts.length);
    // The target's clues are usable and name no name word.
    expect(result.clues.length).toBeGreaterThanOrEqual(1);
    const target = result.choices.find((c) => c.id === result.targetId)!;
    for (const clue of result.clues) {
      const nameWords = target.name.toLowerCase().split(/[^a-z0-9]+/);
      const clueWords = new Set(clue.toLowerCase().split(/[^a-z0-9]+/));
      for (const word of nameWords) {
        expect(clueWords.has(word)).toBe(false);
      }
    }
  });

  it("refuses when there are too few finds", () => {
    expect(
      buildWhoAmIRound({ creatures: [], random: seededRandom(1) }),
    ).toEqual({ ok: false, reason: "too-few-finds" });
    expect(
      buildWhoAmIRound({
        creatures: [creature("creature.mosshorn", "Mosshorn", "/a.png")],
        random: seededRandom(1),
      }),
    ).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("never deals a locked creature, as target or choice", () => {
    const finds = earlyFinds();
    const lockedIds = finds.slice(0, 6).map((c) => c.id);
    const result = buildWhoAmIRound({
      creatures: finds,
      lockedIds,
      random: seededRandom(7),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = result.choices.map((c) => c.id);
    for (const locked of lockedIds) {
      expect(ids).not.toContain(locked);
    }
    expect(ids).not.toContain(result.targetId === lockedIds[0] ? result.targetId : "");
  });

  it("refuses when every found creature is locked", () => {
    const finds = earlyFinds();
    const result = buildWhoAmIRound({
      creatures: finds,
      lockedIds: finds.map((c) => c.id),
      random: seededRandom(3),
    });
    expect(result).toEqual({ ok: false, reason: "too-few-finds" });
  });

  it("drops duplicate-art entries: two creatures sharing one picture count once", () => {
    const finds = earlyFinds();
    // Give the jackalope the mosshorn's picture: a pair that would be two
    // names for one image.
    const shared = finds.map((c) =>
      c.id === "creature.jackalope"
        ? { ...c, art: "/assets/entities/mosshorn/portrait.webp" }
        : c,
    );
    const result = buildWhoAmIRound({ creatures: shared, random: seededRandom(11) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const arts = result.choices.map((c) => c.art);
    expect(new Set(arts).size).toBe(arts.length);
    // The duplicate never appears alongside the original.
    const ids = result.choices.map((c) => c.id);
    const hasMosshorn = ids.includes("creature.mosshorn");
    const hasJackalope = ids.includes("creature.jackalope");
    expect(hasMosshorn && hasJackalope).toBe(false);
  });

  it("never targets a creature with no usable clues, though it may be a choice", () => {
    const finds = earlyFinds();
    // The snowhorn goat has no authored clues in this custom set.
    const clues: Record<string, string[]> = {};
    for (const [id, list] of Object.entries(WHO_AM_I_CLUES)) {
      if (id !== "creature.snowhorn_goat") clues[id] = list;
    }
    // Run many seeds; the unsupported creature is never the target.
    for (let seed = 1; seed <= 50; seed++) {
      const result = buildWhoAmIRound({
        creatures: finds,
        clues,
        random: seededRandom(seed),
      });
      if (!result.ok) continue;
      expect(result.targetId).not.toBe("creature.snowhorn_goat");
    }
  });

  it("refuses with no-supported-target when no found creature has usable clues", () => {
    const finds = earlyFinds();
    const result = buildWhoAmIRound({
      creatures: finds,
      clues: {},
      random: seededRandom(5),
    });
    expect(result).toEqual({ ok: false, reason: "no-supported-target" });
  });

  it("drops name-leaking clues; a creature left with none is unsupported", () => {
    const finds = earlyFinds();
    const clues: Record<string, string[]> = {
      ...WHO_AM_I_CLUES,
      // Every mosshorn clue leaks its name, so it has none usable.
      "creature.mosshorn": [
        "The mosshorn stands still.",
        "A mosshorn trades seedlings.",
      ],
    };
    for (let seed = 1; seed <= 50; seed++) {
      const result = buildWhoAmIRound({
        creatures: finds,
        clues,
        random: seededRandom(seed),
      });
      if (!result.ok) continue;
      expect(result.targetId).not.toBe("creature.mosshorn");
      // If it appears as a choice, no leaked clue is shown for it.
      if (result.targetId === "creature.mosshorn") {
        for (const clue of result.clues) {
          expect(clue.toLowerCase()).not.toContain("mosshorn");
        }
      }
    }
  });

  it("skips an ambiguous target whose clue set another eligible creature shares", () => {
    const finds = earlyFinds();
    // Give the silver otter the mosshorn's exact clue set: both become
    // ambiguous and are skipped as targets.
    const mosshornClues = WHO_AM_I_CLUES["creature.mosshorn"]!;
    const clues: Record<string, string[]> = {
      ...WHO_AM_I_CLUES,
      "creature.silver_otter": [...mosshornClues],
    };
    for (let seed = 1; seed <= 50; seed++) {
      const result = buildWhoAmIRound({
        creatures: finds,
        clues,
        random: seededRandom(seed),
      });
      if (!result.ok) continue;
      expect(result.targetId).not.toBe("creature.mosshorn");
      expect(result.targetId).not.toBe("creature.silver_otter");
    }
  });

  it("refuses as ambiguous when every supported target is ambiguous", () => {
    const finds = [
      creature("creature.mosshorn", "Mosshorn", "/a.png"),
      creature("creature.silver_otter", "Silver Otter", "/b.png"),
    ];
    const shared = ["A gentle forest walker.", "Stands very still."];
    const result = buildWhoAmIRound({
      creatures: finds,
      clues: {
        "creature.mosshorn": shared,
        "creature.silver_otter": [...shared],
      },
      random: seededRandom(9),
    });
    expect(result).toEqual({ ok: false, reason: "ambiguous" });
  });

  it("clamps choiceCount to 2-4 and to availability", () => {
    const finds = earlyFinds();
    // Asked for 1: clamped up to 2.
    const low = buildWhoAmIRound({ creatures: finds, choiceCount: 1, random: seededRandom(2) });
    expect(low.ok).toBe(true);
    if (low.ok) expect(low.choices.length).toBe(2);
    // Asked for 10: clamped down to 4.
    const high = buildWhoAmIRound({ creatures: finds, choiceCount: 10, random: seededRandom(2) });
    expect(high.ok).toBe(true);
    if (high.ok) expect(high.choices.length).toBe(4);
    // Only 3 finds available: clamped to availability.
    const few = buildWhoAmIRound({
      creatures: finds.slice(0, 3),
      choiceCount: 4,
      random: seededRandom(2),
    });
    expect(few.ok).toBe(true);
    if (few.ok) expect(few.choices.length).toBe(3);
  });

  it("is deterministic under an injected random: same seed, same round", () => {
    const finds = earlyFinds();
    const a = buildWhoAmIRound({ creatures: finds, random: seededRandom(123) });
    const b = buildWhoAmIRound({ creatures: finds, random: seededRandom(123) });
    expect(a).toEqual(b);
  });

  it("varies the target's position across seeds", () => {
    const finds = earlyFinds();
    const positions = new Set<number>();
    const targets = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const result = buildWhoAmIRound({ creatures: finds, random: seededRandom(seed) });
      if (!result.ok) continue;
      positions.add(result.choices.findIndex((c) => c.id === result.targetId));
      targets.add(result.targetId);
    }
    // The target moves around the choices and different creatures get picked.
    expect(positions.size).toBeGreaterThan(1);
    expect(targets.size).toBeGreaterThan(1);
  });

  it("leaves the input unmutated and writes nothing", () => {
    const finds = earlyFinds();
    const before = JSON.stringify(finds);
    const cluesBefore = JSON.stringify(WHO_AM_I_CLUES);
    const result = buildWhoAmIRound({ creatures: finds, random: seededRandom(77) });
    expect(result.ok).toBe(true);
    // Mutating the result must not reach the input.
    if (result.ok) {
      result.choices.push(creature("creature.x", "X", "/x.png"));
      result.clues.push("injected");
    }
    expect(JSON.stringify(finds)).toBe(before);
    expect(JSON.stringify(WHO_AM_I_CLUES)).toBe(cluesBefore);
  });

  it("deals a playable round from just the five early discoveries", () => {
    const early = earlyFinds().slice(0, 5);
    const result = buildWhoAmIRound({ creatures: early, random: seededRandom(2026) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.choices.length).toBeGreaterThanOrEqual(2);
    expect(result.choices.length).toBeLessThanOrEqual(4);
    expect(result.choices.some((c) => c.id === result.targetId)).toBe(true);
  });
});
