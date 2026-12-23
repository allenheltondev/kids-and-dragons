import { describe, expect, it } from "vitest";
import { guessWhoAmI, revealWhoAmIClue, startWhoAmI, startWhoAmIFrom808, whoAmICelebration, whoAmIMysteryLabel } from "./who-am-i-reveal";
const choices = [
  { id: "creature.jackalope", name: "Jackalope", art: "/j.png" },
  { id: "creature.mosshorn", name: "Mosshorn", art: null },
  { id: "creature.cloud_whale", name: "Cloud Whale", art: "/w.png" },
];
const round = () => ({ target: { ...choices[0]!, fact: "Quick on its feet." }, choices: choices.map((c) => ({ ...c })), clues: ["Long ears.", "Wears antlers."] });
const start = () => { const r = startWhoAmI(round()); if (!r.ok) throw new Error("x"); return r.state; };
describe("who am i reveal (#809)", () => {
  it("starts neutral", () => {
    const s = start();
    expect(s).toMatchObject({ revealStage: 0, revealedClues: [], pictureReveal: 0, phase: "guessing" });
    const l = whoAmIMysteryLabel(s).toLowerCase();
    expect(l).not.toContain("jackalope"); expect(l).not.toContain("creature."); expect(l).not.toContain(".png");
    expect(whoAmICelebration(s)).toBeNull();
  });
  it("reveals every stage then caps", () => {
    let s = start(); let prev = 0;
    for (let i = 1; i <= 3; i++) {
      s = revealWhoAmIClue(s);
      expect(s.revealStage).toBe(i);
      expect(s.revealedClues).toHaveLength(Math.min(i, 2));
      expect(s.pictureReveal).toBeGreaterThan(prev); expect(s.pictureReveal).toBeLessThan(1);
      prev = s.pictureReveal;
    }
    expect(revealWhoAmIClue(s)).toEqual(s);
  });
  it("allows retry after wrong guesses", () => {
    let s = guessWhoAmI(start(), "creature.mosshorn");
    expect(s.guesses).toEqual(["creature.mosshorn"]); expect(s.phase).toBe("guessing");
    expect(guessWhoAmI(s, "creature.mosshorn")).toEqual(s);
    expect(guessWhoAmI(s, "nope")).toEqual(s);
    s = guessWhoAmI(s, "creature.jackalope");
    expect(s.solved).toBe(true);
  });
  it("solves immediately and celebrates; then inert", () => {
    const s = guessWhoAmI(start(), "creature.jackalope");
    expect(s).toMatchObject({ phase: "solved", pictureReveal: 1 });
    expect(whoAmIMysteryLabel(s)).toContain("Jackalope");
    expect(whoAmICelebration(s)).toEqual({ name: "Jackalope", art: "/j.png", fact: "Quick on its feet." });
    expect(revealWhoAmIClue(s)).toEqual(s);
    expect(guessWhoAmI(s, "creature.mosshorn")).toEqual(s);
  });
  it("replays cleanly and works without art", () => {
    guessWhoAmI(start(), "creature.jackalope");
    expect(start().guesses).toEqual([]);
    const r = round(); r.target.art = null; r.choices.forEach((c) => (c.art = null));
    expect(startWhoAmI(r).ok).toBe(true);
  });
  it("refuses invalid rounds without mutating", () => {
    const bad = (f: (r: ReturnType<typeof round>) => void) => { const r = round(); f(r); expect(startWhoAmI(r)).toEqual({ ok: false, reason: "invalid-round" }); };
    bad((r) => { r.choices = r.choices.slice(0, 1); });
    bad((r) => { r.choices.push({ id: "a", name: "A", art: "/1" }, { id: "b", name: "B", art: "/2" }); });
    bad((r) => { r.choices[1]!.id = r.choices[2]!.id; });
    bad((r) => { r.choices[1]!.art = "/j.png"; });
    bad((r) => { r.choices = r.choices.slice(1); });
    bad((r) => { r.target.fact = " "; });
    bad((r) => { r.target.name = ""; });
    bad((r) => { r.clues = []; });
    bad((r) => { r.clues = ["ok", " "]; });
    bad((r) => { r.clues = ["I am a JACKALOPE"]; });
    const r = round(); const copy = JSON.parse(JSON.stringify(r)); startWhoAmI(r); expect(r).toEqual(copy);
  });
  it("adapts #808 rounds", () => {
    const built = { ok: true as const, targetId: "creature.jackalope", clues: ["Long ears."], choices };
    const r = startWhoAmIFrom808(built, "Fact");
    expect(r.ok && r.state.choiceIds).toEqual(choices.map((c) => c.id));
    for (const b of [{ ok: false as const, reason: "x" }, { ...built, targetId: "zzz" }]) expect(startWhoAmIFrom808(b, "Fact").ok).toBe(false);
    expect(startWhoAmIFrom808(built, "  ").ok).toBe(false);
  });
});
