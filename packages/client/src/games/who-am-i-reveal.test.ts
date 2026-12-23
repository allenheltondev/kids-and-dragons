import { describe, expect, it } from "vitest";
import { guessWhoAmI, revealWhoAmIClue, startWhoAmI, startWhoAmIFrom808, whoAmICelebration, whoAmIMysteryLabel } from "./who-am-i-reveal";
const choices = [
  { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/wolf.png" },
  { id: "creature.cloud_whale", name: "Cloud Whale", art: null },
  { id: "creature.jackalope", name: "Jackalope", art: "/j.png" },
];
const round = () => ({ target: { ...choices[0]!, fact: "Packs sleep together." }, choices, clues: ["Heat glows in my coat.", "I sleep in a pack."] });
const ok = () => { const r = startWhoAmI(round()); if (!r.ok) throw new Error("x"); return r.state; };
describe("who am i reveal (#809)", () => {
  it("starts neutral at stage 0", () => {
    const s = ok();
    expect(s).toMatchObject({ revealStage: 0, revealedClues: [], pictureReveal: 0, phase: "guessing" });
    const l = whoAmIMysteryLabel(s).toLowerCase();
    expect(l).not.toMatch(/wolf|cinder|wolf\.png/);
    expect(whoAmICelebration(s)).toBeNull();
  });
  it("walks every reveal stage and caps", () => {
    let s = ok(); let prev = 0;
    for (let i = 1; i <= 3; i++) {
      s = revealWhoAmIClue(s);
      expect(s.revealStage).toBe(i);
      expect(s.revealedClues).toHaveLength(Math.min(i, 2));
      expect(s.pictureReveal).toBeGreaterThan(prev); expect(s.pictureReveal).toBeLessThan(1);
      prev = s.pictureReveal;
    }
    expect(revealWhoAmIClue(s)).toEqual(s);
  });
  it("retries after wrong guesses", () => {
    let s = guessWhoAmI(ok(), "creature.jackalope");
    expect(s.guesses).toEqual(["creature.jackalope"]); expect(s.phase).toBe("guessing");
    expect(guessWhoAmI(s, "creature.jackalope")).toEqual(s);
    expect(guessWhoAmI(s, "nope")).toEqual(s);
    s = guessWhoAmI(s, "creature.cinder_wolf");
    expect(s.solved).toBe(true);
  });
  it("solves immediately, celebrates, and is inert after", () => {
    const s = guessWhoAmI(ok(), "creature.cinder_wolf");
    expect(s).toMatchObject({ phase: "solved", pictureReveal: 1 });
    expect(whoAmIMysteryLabel(s)).toContain("Cinder Wolf");
    expect(whoAmICelebration(s)).toEqual({ name: "Cinder Wolf", art: "/wolf.png", fact: "Packs sleep together." });
    expect(revealWhoAmIClue(s)).toEqual(s);
    expect(guessWhoAmI(s, "creature.jackalope")).toEqual(s);
  });
  it("replays cleanly, works with null art, does not mutate", () => {
    const r = round(); const snap = JSON.stringify(r);
    const a = startWhoAmI(r); guessWhoAmI((a as any).state, "creature.cinder_wolf");
    expect(JSON.stringify(r)).toBe(snap);
    expect(startWhoAmI(r)).toEqual(a);
    const nullArt = { ...r, target: { ...choices[1]!, fact: "f" }, clues: ["I drift."] };
    expect(startWhoAmI(nullArt).ok).toBe(true);
  });
  it("refuses invalid rounds", () => {
    const r = round();
    const bad = [
      { ...r, choices: [choices[0]!] },
      { ...r, choices: [...choices, ...choices] },
      { ...r, choices: [choices[0]!, { ...choices[1]!, art: "/wolf.png" }] },
      { ...r, target: { ...r.target, id: "x" } },
      { ...r, target: { ...r.target, name: "" } },
      { ...r, target: { ...r.target, fact: " " } },
      { ...r, clues: [] }, { ...r, clues: [" "] }, { ...r, clues: ["I am a CINDER WOLF"] },
    ];
    for (const b of bad) expect(startWhoAmI(b)).toEqual({ ok: false, reason: "invalid-round" });
  });
  it("adapts #808 rounds", () => {
    const built = { ok: true as const, targetId: "creature.cinder_wolf", clues: ["Heat glows."], choices };
    const a = startWhoAmIFrom808(built, "Fact.");
    expect(a).toEqual(startWhoAmI({ target: { ...choices[0]!, fact: "Fact." }, choices, clues: ["Heat glows."] }));
    const inv = { ok: false, reason: "invalid-round" } as const;
    expect(startWhoAmIFrom808({ ok: false, reason: "ambiguous" }, "f")).toEqual(inv);
    expect(startWhoAmIFrom808(built, " ")).toEqual(inv);
    expect(startWhoAmIFrom808({ ...built, targetId: "zzz" }, "f")).toEqual(inv);
    expect(startWhoAmIFrom808({ ...built, choices: [...choices, choices[0]!] }, "f")).toEqual(inv);
  });
});
