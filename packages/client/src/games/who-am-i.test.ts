import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FieldGuide } from "@kad/shared";
import type { CampGameEntry } from "./camp-game-catalog";
import { WHO_AM_I_CLUES, buildWhoAmIRound, validateWhoAmIClues } from "./who-am-i";

const guide = JSON.parse(readFileSync(new URL("../../../../content/field-guide.json", import.meta.url), "utf8")) as FieldGuide;

const entry = (id: string, art: string | null = `/a/${id}.webp`): CampGameEntry => ({
  id,
  kind: "creature",
  name: id.replace(/^creature\./, "").replace(/_/g, " "),
  art,
  source: "household",
});
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const early = ["bone_crawler", "cinder_wolf", "cloud_whale", "embermoth", "jackalope"].map((n) => entry(`creature.${n}`));

describe("authored clues", () => {
  it("cover at least eight real Field Guide creatures, including the early finds", () => {
    const ids = Object.keys(WHO_AM_I_CLUES);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    for (const e of early) expect(ids).toContain(e.id);
    for (const id of ids) expect(guide.entries[id]?.category).toBe("creatures");
  });
  it("validate against real names and never share a clue", () => {
    const names = Object.fromEntries(Object.values(guide.entries).map((e) => [e.id, e.title]));
    expect(validateWhoAmIClues(WHO_AM_I_CLUES, names)).toEqual({ ok: true, errors: [] });
    const all = Object.values(WHO_AM_I_CLUES).flat();
    expect(new Set(all).size).toBe(all.length);
  });
  it("reports leaks, blanks and unknown ids", () => {
    const r = validateWhoAmIClues({ "creature.mosshorn": ["A Mosshorn!", " "], "creature.x": [] }, { "creature.mosshorn": "Mosshorn" });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code).sort()).toEqual(["empty-clue", "name-leak", "no-clues", "unknown-creature"]);
  });
});

describe("buildWhoAmIRound", () => {
  it("plays with early discoveries", () => {
    const r = buildWhoAmIRound({ creatures: early, random: seeded(1) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.choices.length).toBeGreaterThanOrEqual(2);
    expect(r.choices.filter((c) => c.id === r.targetId)).toHaveLength(1);
    expect(r.clues.length).toBeGreaterThan(0);
  });
  it("clamps choiceCount to 2-4 and availability", () => {
    expect((buildWhoAmIRound({ creatures: early, choiceCount: 9, random: seeded(2) }) as any).choices).toHaveLength(4);
    expect((buildWhoAmIRound({ creatures: early, choiceCount: 0, random: seeded(2) }) as any).choices).toHaveLength(2);
    expect((buildWhoAmIRound({ creatures: early.slice(0, 2), choiceCount: 4 }) as any).choices).toHaveLength(2);
  });
  it("refuses too few finds, counting locked and duplicate art out", () => {
    expect(buildWhoAmIRound({ creatures: early.slice(0, 1) })).toEqual({ ok: false, reason: "too-few-finds" });
    expect(buildWhoAmIRound({ creatures: early.slice(0, 2), lockedIds: [early[0]!.id] })).toEqual({ ok: false, reason: "too-few-finds" });
    const dup = [entry("creature.jackalope", "/same.webp"), entry("creature.mosshorn", "/same.webp"), entry("creature.embermoth", null)];
    expect(buildWhoAmIRound({ creatures: dup })).toEqual({ ok: false, reason: "too-few-finds" });
  });
  it("never shows locked creatures or repeated art", () => {
    const pool = [...early, entry("creature.mosshorn", "/a/creature.jackalope.webp")];
    for (let s = 0; s < 30; s++) {
      const r = buildWhoAmIRound({ creatures: pool, lockedIds: ["creature.cinder_wolf"], random: seeded(s), choiceCount: 4 });
      if (!r.ok) throw new Error("expected ok");
      const ids = r.choices.map((c) => c.id);
      expect(ids).not.toContain("creature.cinder_wolf");
      expect(new Set(r.choices.map((c) => c.art)).size).toBe(r.choices.length);
    }
  });
  it("never targets a creature without usable clues", () => {
    const pool = [entry("creature.unknown_thing"), entry("creature.mosshorn")];
    for (let s = 0; s < 20; s++) {
      const r = buildWhoAmIRound({ creatures: pool, random: seeded(s) });
      expect(r.ok && r.targetId).toBe("creature.mosshorn");
    }
    expect(buildWhoAmIRound({ creatures: [entry("creature.a"), entry("creature.b")] })).toEqual({ ok: false, reason: "no-supported-target" });
  });
  it("drops name-leaking clues", () => {
    const clues = { "creature.mosshorn": ["The mosshorn grazes.", "Moss grows on my head."], "creature.jackalope": ["Fast."] };
    const r = buildWhoAmIRound({ creatures: [entry("creature.mosshorn"), entry("creature.jackalope")], clues, random: () => 0 });
    expect(r.ok && r.clues.every((c) => !/mosshorn/i.test(c))).toBe(true);
  });
  it("skips ambiguous targets and refuses when none is fair", () => {
    const pool = [entry("creature.mosshorn"), entry("creature.jackalope"), entry("creature.embermoth")];
    const clues = { "creature.mosshorn": ["Grazes."], "creature.jackalope": ["Grazes."], "creature.embermoth": ["Flutters."] };
    for (let s = 0; s < 20; s++) {
      const r = buildWhoAmIRound({ creatures: pool, clues, random: seeded(s) });
      expect(r.ok && r.targetId).toBe("creature.embermoth");
    }
    expect(buildWhoAmIRound({ creatures: pool.slice(0, 2), clues })).toEqual({ ok: false, reason: "ambiguous" });
  });
  it("orders deterministically per seed and moves the answer across seeds", () => {
    const a = buildWhoAmIRound({ creatures: early, random: seeded(7) });
    expect(buildWhoAmIRound({ creatures: early, random: seeded(7) })).toEqual(a);
    const positions = new Set<number>();
    for (let s = 0; s < 40; s++) {
      const r = buildWhoAmIRound({ creatures: early, random: seeded(s), choiceCount: 3 });
      if (r.ok) positions.add(r.choices.findIndex((c) => c.id === r.targetId));
    }
    expect(positions.size).toBeGreaterThan(1);
  });
  it("does not mutate its inputs", () => {
    const creatures = early.map((e) => ({ ...e }));
    const clues = JSON.parse(JSON.stringify(WHO_AM_I_CLUES));
    const before = JSON.stringify({ creatures, clues });
    buildWhoAmIRound({ creatures, clues, lockedIds: ["creature.jackalope"], random: seeded(3) });
    expect(JSON.stringify({ creatures, clues })).toBe(before);
  });
});
