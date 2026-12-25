import { describe, expect, it } from "vitest";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmIChoiceLabel,
  whoAmICelebration,
  whoAmIMysteryLabel,
  type WhoAmIState,
} from "./who-am-i-reveal";

const target = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/cinder.png", fact: "Cinder wolves sleep in one warm pile." };
const choices = [
  { id: "creature.bone_crawler", name: "Bone Crawler", art: "/bone.png" },
  target,
  { id: "creature.cloud_whale", name: "Cloud Whale", art: "/whale.png" },
];
const clues = ["Heat glows faintly beneath my ash-dark coat.", "My pack sleeps curled together like one animal."];

function start(overrides: Partial<Parameters<typeof startWhoAmI>[0]> = {}): WhoAmIState {
  const r = startWhoAmI({ target, choices, clues, ...overrides });
  if (!r.ok) throw new Error(`expected a round, got ${r.reason}`);
  return r.state;
}

const refused = (round: Parameters<typeof startWhoAmI>[0]) => expect(startWhoAmI(round)).toEqual({ ok: false, reason: "invalid-round" });

describe("who am i reveal (#809)", () => {
  describe("start", () => {
    it("starts at stage 0 with nothing revealed, a neutral mystery and no celebration", () => {
      const s = start();
      expect(s).toMatchObject({
        targetId: target.id,
        choiceIds: choices.map((c) => c.id),
        clues,
        revealStage: 0,
        revealedClues: 0,
        pictureReveal: 0,
        guesses: [],
        solved: false,
        phase: "guessing",
      });
      expect(whoAmICelebration(s)).toBeNull();
    });

    it("keeps the mystery label neutral: no name, id slug or art path", () => {
      const label = whoAmIMysteryLabel(start()).toLowerCase();
      expect(label).not.toContain("cinder");
      expect(label).not.toContain("wolf");
      expect(label).not.toContain("creature.cinder");
      expect(label).not.toContain("cinder_wolf");
      expect(label).not.toContain(".png");
    });

    it("does not mutate the input round", () => {
      const round = { target: { ...target }, choices: choices.map((c) => ({ ...c })), clues: [...clues] };
      const snapshot = JSON.parse(JSON.stringify(round));
      const r = startWhoAmI(round);
      expect(r.ok).toBe(true);
      expect(round).toEqual(snapshot);
    });

    it("plays a round with no art", () => {
      const noArt = choices.map((c) => ({ ...c, art: null }));
      const r = startWhoAmI({ target: { ...target, art: null }, choices: noArt, clues });
      expect(r.ok).toBe(true);
      if (r.ok) {
        const s = guessWhoAmI(revealWhoAmIClue(r.state), target.id);
        expect(whoAmICelebration(s)).toEqual({ name: "Cinder Wolf", art: null, fact: target.fact });
      }
    });
  });

  describe("reveal stages", () => {
    it("shows one more clue and more of the picture on each tap, up to every clue", () => {
      let s = start();
      const seen: { revealStage: number; revealedClues: number; pictureReveal: number }[] = [];
      for (let i = 0; i < clues.length + 1; i++) {
        s = revealWhoAmIClue(s);
        seen.push({ revealStage: s.revealStage, revealedClues: s.revealedClues, pictureReveal: s.pictureReveal });
      }
      expect(seen.map((x) => x.revealStage)).toEqual([1, 2, 3]);
      expect(seen.map((x) => x.revealedClues)).toEqual([1, 2, 2]);
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.pictureReveal).toBeGreaterThan(seen[i - 1]!.pictureReveal);
      expect(seen[0]!.pictureReveal).toBeGreaterThan(0);
      expect(seen.at(-1)!.pictureReveal).toBeLessThan(1);
    });

    it("stops at the cap: taps past the last stage change nothing", () => {
      let s = start();
      for (let i = 0; i < clues.length + 1; i++) s = revealWhoAmIClue(s);
      const capped = revealWhoAmIClue(s);
      expect(capped).toEqual(s);
      expect(capped.revealStage).toBe(clues.length + 1);
    });

    it("keeps the mystery neutral through every reveal stage", () => {
      let s = start();
      for (let i = 0; i <= clues.length; i++) {
        expect(whoAmIMysteryLabel(s)).toBe("Mystery creature");
        s = revealWhoAmIClue(s);
      }
    });

    it("does not mutate the state it was given", () => {
      const s = start();
      const before = JSON.parse(JSON.stringify(s));
      revealWhoAmIClue(s);
      expect(s).toEqual(before);
    });
  });

  describe("guesses", () => {
    it("a wrong guess is recorded once and play carries on", () => {
      const wrong = choices[0]!.id;
      let s = guessWhoAmI(start(), wrong);
      expect(s.guesses).toEqual([wrong]);
      expect(s.phase).toBe("guessing");
      expect(s.solved).toBe(false);
      s = guessWhoAmI(s, wrong);
      expect(s.guesses).toEqual([wrong]);
      s = guessWhoAmI(revealWhoAmIClue(s), target.id);
      expect(s.solved).toBe(true);
    });

    it("a wrong guess does not reveal more or cost progress", () => {
      const s = revealWhoAmIClue(start());
      const after = guessWhoAmI(s, choices[2]!.id);
      expect(after.revealStage).toBe(s.revealStage);
      expect(after.pictureReveal).toBe(s.pictureReveal);
    });

    it("unknown ids change nothing", () => {
      const s = start();
      expect(guessWhoAmI(s, "creature.not_in_round")).toEqual(s);
      expect(guessWhoAmI(s, "")).toEqual(s);
    });

    it("immediate success: a right guess at stage 0 solves the round", () => {
      const s = guessWhoAmI(start(), target.id);
      expect(s).toMatchObject({ solved: true, phase: "solved", pictureReveal: 1, revealStage: 0 });
      expect(whoAmIMysteryLabel(s)).toBe("It is Cinder Wolf!");
    });

    it("solving after reveals celebrates the full creature, its name and its fact", () => {
      const s = guessWhoAmI(revealWhoAmIClue(revealWhoAmIClue(start())), target.id);
      expect(whoAmICelebration(s)).toEqual({ name: "Cinder Wolf", art: "/cinder.png", fact: target.fact });
      expect(whoAmIMysteryLabel(s)).toContain("Cinder Wolf");
    });

    it("after solving, guesses and reveals are inert", () => {
      const solved = guessWhoAmI(revealWhoAmIClue(start()), target.id);
      expect(revealWhoAmIClue(solved)).toEqual(solved);
      expect(guessWhoAmI(solved, choices[0]!.id)).toEqual(solved);
      expect(guessWhoAmI(solved, target.id)).toEqual(solved);
    });
  });

  describe("replay", () => {
    it("a fresh start after a solve begins at stage 0 again", () => {
      const solved = guessWhoAmI(revealWhoAmIClue(start()), target.id);
      const again = start();
      expect(again.revealStage).toBe(0);
      expect(again.solved).toBe(false);
      expect(again.guesses).toEqual([]);
      expect(solved.solved).toBe(true);
    });
  });

  describe("answer labels", () => {
    it("labels each answer button with its creature name", () => {
      const s = start();
      expect(whoAmIChoiceLabel(s, target.id)).toBe("Guess Cinder Wolf");
      expect(whoAmIChoiceLabel(s, "creature.bone_crawler")).toBe("Guess Bone Crawler");
      expect(whoAmIChoiceLabel(s, "creature.nope")).toBeNull();
    });
  });

  describe("refusals", () => {
    it("refuses fewer than 2 or more than 4 choices", () => {
      refused({ target, choices: [target], clues });
      refused({ target, choices: [...choices, { id: "x", name: "X", art: "/x.png" }, { id: "y", name: "Y", art: "/y.png" }], clues });
    });

    it("refuses duplicate choice ids", () => {
      refused({ target, choices: [target, { ...choices[0]!, id: target.id }], clues });
    });

    it("refuses duplicate non-null choice art, but allows several null arts", () => {
      refused({ target, choices: [target, { id: "a", name: "A", art: "/same.png" }, { id: "b", name: "B", art: "/same.png" }], clues });
      const ok = startWhoAmI({ target: { ...target, art: null }, choices: [{ ...target, art: null }, { id: "a", name: "A", art: null }], clues });
      expect(ok.ok).toBe(true);
    });

    it("refuses when the target is absent from the choices or appears twice", () => {
      refused({ target, choices: choices.filter((c) => c.id !== target.id), clues });
      refused({ target, choices: [...choices, { ...target }], clues });
    });

    it("refuses an empty target name or fact", () => {
      refused({ target: { ...target, name: "  " }, choices, clues });
      refused({ target: { ...target, fact: "" }, choices, clues });
      refused({ target: { ...target, fact: "   " }, choices, clues });
    });

    it("refuses no clues or a blank clue", () => {
      refused({ target, choices, clues: [] });
      refused({ target, choices, clues: [clues[0]!, "  "] });
    });

    it("refuses a clue containing the target name, in any case", () => {
      refused({ target, choices, clues: ["A CINDER WOLF lives here.", clues[1]!] });
      refused({ target, choices, clues: ["Mind the cinder wolf tracks."] });
    });

    it("never throws on malformed input", () => {
      expect(() => startWhoAmI(null as never)).not.toThrow();
      expect(startWhoAmI(null as never)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI({ target: null, choices, clues } as never)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI({ target, choices: "nope", clues } as never)).toEqual({ ok: false, reason: "invalid-round" });
    });
  });

  describe("adapter from #808", () => {
    const built = { ok: true as const, targetId: target.id, clues, choices };

    it("behaves exactly like startWhoAmI with the matching choice and the shell's fact", () => {
      const from808 = startWhoAmIFrom808(built, target.fact);
      const direct = startWhoAmI({ target: { ...target, fact: target.fact }, choices, clues });
      expect(from808).toEqual(direct);
      if (from808.ok) {
        expect(from808.state.choiceIds).toEqual(choices.map((c) => c.id));
        expect(from808.state.clues).toEqual(clues);
      }
    });

    it("does not mutate the built round", () => {
      const copy = JSON.parse(JSON.stringify(built));
      startWhoAmIFrom808(built, target.fact);
      expect(built).toEqual(copy);
    });

    it("refuses a failed build, a blank fact, an absent or duplicated target", () => {
      expect(startWhoAmIFrom808({ ok: false, reason: "too-few-finds" }, target.fact)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(built, "  ")).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808({ ...built, choices: choices.filter((c) => c.id !== target.id) }, target.fact)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808({ ...built, choices: [...choices, { ...target }] }, target.fact)).toEqual({ ok: false, reason: "invalid-round" });
    });
  });
});
