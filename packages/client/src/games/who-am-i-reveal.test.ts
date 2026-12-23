/** Who Am I? reveal core (#809): every reveal stage, retry, immediate
 * success, clean replay, cached art (null), and every refusal. Pure core:
 * no narration, no fetch, no writes. */

import { describe, expect, it } from "vitest";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmICelebration,
  whoAmIMysteryLabel,
  type WhoAmIPicture,
  type WhoAmIRound,
  type WhoAmIState,
} from "./who-am-i-reveal";

const bone: WhoAmIPicture = { id: "creature.bone_crawler", name: "Bone Crawler", art: "/assets/bone.webp" };
const wolf: WhoAmIPicture = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/assets/wolf.webp" };
const whale: WhoAmIPicture = { id: "creature.cloud_whale", name: "Cloud Whale", art: "/assets/whale.webp" };
const otter: WhoAmIPicture = { id: "creature.silver_otter", name: "Silver Otter", art: "/assets/otter.webp" };

const CLUES = ["I build a protective shell.", "When I outgrow it, a younger one moves in."];
const FACT = "Bone Crawlers carry their home on their back.";

function round(overrides: Partial<WhoAmIRound> = {}): WhoAmIRound {
  return {
    target: { ...bone, fact: FACT },
    choices: [bone, wolf, whale],
    clues: [...CLUES],
    ...overrides,
  };
}

function started(overrides: Partial<WhoAmIRound> = {}): WhoAmIState {
  const r = startWhoAmI(round(overrides));
  if (!r.ok) throw new Error("expected a valid round");
  return r.state;
}

describe("who am i reveal (#809)", () => {
  describe("startWhoAmI refusals (invalid-round, never throws)", () => {
    it("refuses fewer than 2 or more than 4 choices", () => {
      expect(startWhoAmI(round({ choices: [bone] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(
        startWhoAmI(round({ choices: [bone, wolf, whale, otter, { ...wolf, id: "x", art: "/x.webp" }] })),
      ).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses duplicate choice ids", () => {
      expect(startWhoAmI(round({ choices: [bone, wolf, { ...whale, id: "creature.cinder_wolf" }] }))).toEqual({
        ok: false,
        reason: "invalid-round",
      });
    });

    it("refuses duplicate non-null choice art", () => {
      expect(startWhoAmI(round({ choices: [bone, wolf, { ...whale, art: "/assets/wolf.webp" }] }))).toEqual({
        ok: false,
        reason: "invalid-round",
      });
    });

    it("allows duplicate null art (missing art still plays)", () => {
      const r = startWhoAmI(round({ choices: [bone, { ...wolf, art: null }, { ...whale, art: null }] }));
      expect(r.ok).toBe(true);
    });

    it("refuses when the target is absent or duplicated in choices", () => {
      expect(startWhoAmI(round({ choices: [wolf, whale, otter] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ choices: [bone, bone, wolf] }))).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses an empty target name or fact", () => {
      expect(startWhoAmI(round({ target: { ...bone, name: "", fact: FACT } }))).toEqual({
        ok: false,
        reason: "invalid-round",
      });
      expect(startWhoAmI(round({ target: { ...bone, name: "  ", fact: FACT } }))).toEqual({
        ok: false,
        reason: "invalid-round",
      });
      expect(startWhoAmI(round({ target: { ...bone, fact: "" } }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ target: { ...bone, fact: "   " } }))).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses no clues or a blank clue", () => {
      expect(startWhoAmI(round({ clues: [] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ clues: ["   "] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ clues: [CLUES[0]!, "  "] }))).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses a clue containing the target name, case-insensitively", () => {
      expect(startWhoAmI(round({ clues: ["I am a Bone Crawler"] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ clues: ["i am a bone crawler"] }))).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI(round({ clues: ["My shell is made of bone."] }))).toEqual({
        ok: false,
        reason: "invalid-round",
      });
    });
  });

  describe("start state", () => {
    it("begins at stage 0 with no clues revealed, pictureReveal 0, a neutral label and no celebration", () => {
      const state = started();
      expect(state.revealStage).toBe(0);
      expect(state.revealedClues).toBe(0);
      expect(state.pictureReveal).toBe(0);
      expect(state.guesses).toEqual([]);
      expect(state.solved).toBe(false);
      expect(state.phase).toBe("guessing");
      expect(state.targetId).toBe(bone.id);
      expect(state.choiceIds).toEqual([bone.id, wolf.id, whale.id]);
      expect(state.clues).toEqual(CLUES);
      const label = whoAmIMysteryLabel(state);
      expect(label.toLowerCase()).not.toContain("bone");
      expect(label.toLowerCase()).not.toContain("crawler");
      expect(label).not.toContain(bone.id);
      expect(label).not.toContain(bone.art!);
      expect(whoAmICelebration(state)).toBeNull();
    });

    it("never mutates the input round", () => {
      const r = round();
      const snapshot = JSON.parse(JSON.stringify(r));
      startWhoAmI(r);
      expect(r).toEqual(snapshot);
    });
  });

  describe("every reveal stage", () => {
    it("advances one stage per tap, revealing one more clue and more picture, capped at clues.length + 1", () => {
      let state = started();
      const cap = CLUES.length + 1;
      let previousPicture = 0;
      for (let stage = 1; stage <= cap; stage++) {
        state = revealWhoAmIClue(state);
        expect(state.revealStage).toBe(stage);
        expect(state.revealedClues).toBe(Math.min(stage, CLUES.length));
        expect(state.pictureReveal).toBeGreaterThan(previousPicture);
        expect(state.pictureReveal).toBeLessThan(1);
        previousPicture = state.pictureReveal;
      }
      // At the cap, further taps are inert.
      const atCap = state;
      expect(revealWhoAmIClue(atCap)).toBe(atCap);
      expect(revealWhoAmIClue(atCap)).toBe(atCap);
    });

    it("keeps the label neutral at every reveal stage until solved", () => {
      let state = started();
      const cap = CLUES.length + 1;
      for (let stage = 0; stage <= cap; stage++) {
        const label = whoAmIMysteryLabel(state);
        expect(label.toLowerCase()).not.toContain("bone");
        expect(label.toLowerCase()).not.toContain("crawler");
        expect(state.pictureReveal).toBeLessThan(1);
        state = revealWhoAmIClue(state);
      }
    });
  });

  describe("guesses", () => {
    it("solves on an immediate correct guess: full picture, name label, celebration with name/art/fact", () => {
      let state = started();
      state = guessWhoAmI(state, bone.id);
      expect(state.solved).toBe(true);
      expect(state.phase).toBe("solved");
      expect(state.pictureReveal).toBe(1);
      expect(whoAmIMysteryLabel(state)).toBe("Bone Crawler");
      expect(whoAmICelebration(state)).toEqual({ name: "Bone Crawler", art: "/assets/bone.webp", fact: FACT });
    });

    it("records a wrong guess once and allows another try; repeated wrong and unknown ids change nothing", () => {
      let state = started();
      state = guessWhoAmI(state, wolf.id);
      expect(state.guesses).toEqual([wolf.id]);
      expect(state.solved).toBe(false);
      expect(state.phase).toBe("guessing");
      // Repeated wrong guess: no change.
      const afterWrong = state;
      expect(guessWhoAmI(afterWrong, wolf.id)).toBe(afterWrong);
      // Unknown id: no change.
      expect(guessWhoAmI(afterWrong, "creature.unknown")).toBe(afterWrong);
      // Another wrong choice is recorded once.
      state = guessWhoAmI(state, whale.id);
      expect(state.guesses).toEqual([wolf.id, whale.id]);
      // Retry succeeds.
      state = guessWhoAmI(state, bone.id);
      expect(state.solved).toBe(true);
      expect(state.phase).toBe("solved");
    });

    it("is inert after solving: guesses and reveals change nothing", () => {
      let state = started();
      state = revealWhoAmIClue(state);
      state = guessWhoAmI(state, bone.id);
      const solved = state;
      expect(guessWhoAmI(solved, wolf.id)).toBe(solved);
      expect(guessWhoAmI(solved, bone.id)).toBe(solved);
      expect(revealWhoAmIClue(solved)).toBe(solved);
      expect(solved.guesses).toEqual([]);
    });
  });

  describe("clean replay", () => {
    it("a fresh startWhoAmI after solving begins a clean round", () => {
      let state = started();
      state = revealWhoAmIClue(state);
      state = guessWhoAmI(state, wolf.id);
      state = guessWhoAmI(state, bone.id);
      expect(state.solved).toBe(true);
      // Replay: a brand new round.
      const fresh = started();
      expect(fresh.solved).toBe(false);
      expect(fresh.phase).toBe("guessing");
      expect(fresh.revealStage).toBe(0);
      expect(fresh.revealedClues).toBe(0);
      expect(fresh.pictureReveal).toBe(0);
      expect(fresh.guesses).toEqual([]);
      expect(whoAmICelebration(fresh)).toBeNull();
      expect(whoAmIMysteryLabel(fresh)).not.toBe("Bone Crawler");
    });
  });

  describe("cached art and no narration", () => {
    it("plays with art: null on every choice", () => {
      const noArt = round({
        target: { id: "creature.bone_crawler", name: "Bone Crawler", art: null, fact: FACT },
        choices: [
          { id: "creature.bone_crawler", name: "Bone Crawler", art: null },
          { id: "creature.cinder_wolf", name: "Cinder Wolf", art: null },
          { id: "creature.cloud_whale", name: "Cloud Whale", art: null },
        ],
      });
      let state = started({ target: noArt.target, choices: noArt.choices });
      state = revealWhoAmIClue(state);
      state = guessWhoAmI(state, bone.id);
      expect(state.solved).toBe(true);
      expect(whoAmICelebration(state)).toEqual({ name: "Bone Crawler", art: null, fact: FACT });
    });

    it("is a pure core: the same inputs always give the same outputs, with no narration or side effects", () => {
      const a = started();
      const b = started();
      expect(a).toEqual(b);
      expect(revealWhoAmIClue(a)).toEqual(revealWhoAmIClue(b));
      expect(guessWhoAmI(a, wolf.id)).toEqual(guessWhoAmI(b, wolf.id));
    });
  });

  describe("startWhoAmIFrom808 adapter", () => {
    const built = { ok: true as const, targetId: bone.id, clues: [...CLUES], choices: [bone, wolf, whale] };

    it("behaves exactly as startWhoAmI with the target from choices and the supplied fact", () => {
      const from808 = startWhoAmIFrom808(built, FACT);
      const direct = startWhoAmI(round());
      expect(from808.ok).toBe(true);
      expect(direct.ok).toBe(true);
      if (from808.ok && direct.ok) {
        expect(from808.state.targetId).toBe(direct.state.targetId);
        expect(from808.state.choiceIds).toEqual(direct.state.choiceIds);
        expect(from808.state.clues).toEqual(direct.state.clues);
        expect(from808.state.target.fact).toBe(FACT);
      }
    });

    it("preserves choice order and clues, and does not mutate the input", () => {
      const builtInput = { ok: true as const, targetId: bone.id, clues: [...CLUES], choices: [whale, bone, wolf] };
      const snapshot = JSON.parse(JSON.stringify(builtInput));
      const r = startWhoAmIFrom808(builtInput, FACT);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.state.choiceIds).toEqual([whale.id, bone.id, wolf.id]);
      expect(builtInput).toEqual(snapshot);
    });

    it("refuses invalid-round when built.ok is not true, the target is absent or duplicated, or fact is blank", () => {
      expect(startWhoAmIFrom808({ ok: false, reason: "ambiguous" }, FACT)).toEqual({
        ok: false,
        reason: "invalid-round",
      });
      expect(startWhoAmIFrom808({ ...built, targetId: "creature.unknown" }, FACT)).toEqual({
        ok: false,
        reason: "invalid-round",
      });
      expect(
        startWhoAmIFrom808({ ...built, choices: [bone, bone, wolf] }, FACT),
      ).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(built, "")).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(built, "   ")).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses every startWhoAmI refusal too (e.g. a clue leaking the name)", () => {
      const leaking = { ok: true as const, targetId: bone.id, clues: ["I am a Bone Crawler"], choices: [bone, wolf] };
      expect(startWhoAmIFrom808(leaking, FACT)).toEqual({ ok: false, reason: "invalid-round" });
    });
  });
});
