import { describe, expect, it } from "vitest";
import { guessWhoAmI, revealWhoAmIClue, startWhoAmI, startWhoAmIFrom808, whoAmICelebration, whoAmIMysteryLabel } from "./who-am-i-reveal";

const choices = [
  { id: "creature.jackalope", name: "Jackalope", art: "a/jack.webp" },
  { id: "creature.mosshorn", name: "Mosshorn", art: null },
  { id: "creature.cloud_whale", name: "Cloud Whale", art: "a/whale.webp" },
];
const round = { target: { ...choices[0]!, fact: "Quick on its feet." }, choices, clues: ["Rabbit with antlers.", "Fast in fields."] };
const start = () => { const r = startWhoAmI(round); if (!r.ok) throw new Error("x"); return r.state; };

describe("who-am-i reveal", () => {
  it("starts neutral", () => {
    const s = start();
    expect(s).toMatchObject({ revealStage: 0, revealedClues: [], pictureReveal: 0, phase: "guessing" });
    const l = whoAmIMysteryLabel(s).toLowerCase();
    expect(l).not.toContain("jackalope"); expect(l).not.toContain("jack"); expect(l).not.toContain("webp");
    expect(whoAmICelebration(s)).toBeNull();
  });
  it("walks every reveal stage and caps", () => {
    let s = start(); let prev = 0;
    for (let i = 1; i <= 3; i++) {
      s = revealWhoAmIClue(s);
      expect(s.revealStage).toBe(i);
      expect(s.revealedClues).toEqual(round.clues.slice(0, Math.min(i, 2)));
      expect(s.pictureReveal).toBeGreaterThan(prev); expect(s.pictureReveal).toBeLessThan(1);
      prev = s.pictureReveal;
    }
    expect(revealWhoAmIClue(s)).toEqual(s);
  });
  it("allows retry after wrong guesses, ignoring repeats and unknown ids", () => {
    let s = guessWhoAmI(start(), "creature.mosshorn");
    expect(s.guesses).toEqual(["creature.mosshorn"]); expect(s.phase).toBe("guessing");
    expect(guessWhoAmI(s, "creature.mosshorn")).toEqual(s);
    expect(guessWhoAmI(s, "nope")).toEqual(s);
    s = guessWhoAmI(s, "creature.jackalope");
    expect(s.solved).toBe(true);
  });
  it("solves immediately and goes inert", () => {
    const s = guessWhoAmI(start(), "creature.jackalope");
    expect(s).toMatchObject({ phase: "solved", pictureReveal: 1 });
    expect(whoAmIMysteryLabel(s)).toContain("Jackalope");
    expect(whoAmICelebration(s)).toEqual({ name: "Jackalope", art: "a/jack.webp", fact: "Quick on its feet." });
    expect(revealWhoAmIClue(s)).toEqual(s);
    expect(guessWhoAmI(s, "creature.mosshorn")).toEqual(s);
  });
  it("plays without art and replays cleanly without mutating input", () => {
    const copy = JSON.stringify(round);
    const a = start(); guessWhoAmI(revealWhoAmIClue(a), "creature.jackalope");
    expect(JSON.stringify(round)).toBe(copy);
    expect(start()).toEqual(a);
    const t = startWhoAmI({ ...round, target: { id: "creature.mosshorn", name: "Mosshorn", art: null, fact: "f" } });
    expect(t.ok).toBe(true);
    if (t.ok) expect(whoAmICelebration(guessWhoAmI(t.state, "creature.mosshorn"))?.art).toBeNull();
  });
  it("refuses invalid rounds", () => {
    const bad = (r: object) => expect(startWhoAmI({ ...round, ...r } as never)).toEqual({ ok: false, reason: "invalid-round" });
    bad({ choices: [choices[0]!] });
    bad({ choices: [...choices, { id: "d", name: "D", art: "d" }, { id: "e", name: "E", art: "e" }] });
    bad({ choices: [choices[0]!, choices[0]!] });
    bad({ choices: [choices[0]!, { id: "x", name: "X", art: "a/jack.webp" }] });
    bad({ choices: [choices[1]!, choices[2]!] });
    bad({ target: { ...round.target, fact: " " } });
    bad({ target: { ...round.target, name: "" } });
    bad({ clues: [] });
    bad({ clues: ["ok", " "] });
    bad({ clues: ["I am a JACKALOPE"] });
  });
  it("adapts from 808", () => {
    const built = { ok: true as const, targetId: "creature.jackalope", clues: round.clues, choices };
    const r = startWhoAmIFrom808(built, "Quick on its feet.");
    expect(r).toEqual(startWhoAmI(round));
    const no = { ok: false, reason: "invalid-round" };
    expect(startWhoAmIFrom808({ ok: false, reason: "ambiguous" }, "f")).toEqual(no);
    expect(startWhoAmIFrom808(built, "  ")).toEqual(no);
    expect(startWhoAmIFrom808({ ...built, targetId: "zzz" }, "f")).toEqual(no);
  });
});
