import { describe, expect, it, vi } from "vitest";
import { buildWhoAmIRound } from "./who-am-i";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmICelebration,
  whoAmIMysteryLabel,
  type WhoAmIPicture,
  type WhoAmIState,
} from "./who-am-i-reveal";

const bone: WhoAmIPicture = { id: "creature.bone_crawler", name: "Bone Crawler", art: "/assets/bone.webp" };
const wolf: WhoAmIPicture = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/assets/wolf.webp" };
const whale: WhoAmIPicture = { id: "creature.cloud_whale", name: "Cloud Whale", art: "/assets/whale.webp" };

const FACT = "Bone Crawlers build shells from the fossils of old sea floors.";
const CLUES = ["I build a protective shell from loose fossil fragments.", "When I outgrow my shell, a younger one moves in."];

function round(overrides: {
  target?: WhoAmIPicture & { fact: string };
  choices?: WhoAmIPicture[];
  clues?: string[];
} = {}) {
  return {
    target: overrides.target ?? { ...bone, fact: FACT },
    choices: overrides.choices ?? [{ ...bone }, { ...wolf }, { ...whale }],
    clues: overrides.clues ?? [...CLUES],
  };
}

function started(state: WhoAmIState | undefined): WhoAmIState {
  expect(state).toBeDefined();
  return state!;
}

function play(state: WhoAmIState): WhoAmIState {
  // A full round with no art lookup, no fetch and no narration: reveal every
  // stage, then solve.
  let s = state;
  for (let i = 0; i < s.clues.length + 2; i++) s = revealWhoAmIClue(s);
  return guessWhoAmI(s, s.targetId);
}

describe("who am i reveal (#809)", () => {
  describe("startWhoAmI", () => {
    it("starts a fair round at stage 0 with a neutral label and no celebration", () => {
      const r = startWhoAmI(round());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const s = r.state;
      expect(s.targetId).toBe(bone.id);
      expect(s.choiceIds).toEqual([bone.id, wolf.id, whale.id]);
      expect(s.clues).toEqual(CLUES);
      expect(s.revealStage).toBe(0);
      expect(s.revealedClues).toBe(0);
      expect(s.revealedClueTexts).toEqual([]);
      expect(s.pictureReveal).toBe(0);
      expect(s.guesses).toEqual([]);
      expect(s.solved).toBe(false);
      expect(s.phase).toBe("guessing");
      expect(whoAmICelebration(s)).toBeNull();
      const label = whoAmIMysteryLabel(s);
      expect(label.toLowerCase()).not.toContain(bone.name.toLowerCase());
      expect(label).not.toContain(bone.id);
      expect(label).not.toContain("bone_crawler");
      expect(label).not.toContain("bone-crawler");
      expect(label).not.toContain(bone.art!);
    });

    it("never mutates the input round", () => {
      const input = round();
      const snapshot = JSON.parse(JSON.stringify(input));
      const r = startWhoAmI(input);
      expect(r.ok).toBe(true);
      expect(JSON.parse(JSON.stringify(input))).toEqual(snapshot);
    });

    it("plays with missing art (art: null)", () => {
      const noArt = (p: WhoAmIPicture): WhoAmIPicture => ({ ...p, art: null });
      const r = startWhoAmI(round({
        target: { ...noArt(bone), fact: FACT },
        choices: [noArt(bone), noArt(wolf)],
      }));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const solved = play(r.state);
      expect(solved.solved).toBe(true);
      expect(whoAmICelebration(solved)).toEqual({ name: bone.name, art: null, fact: FACT });
    });

    it.each([
      ["fewer than 2 choices", round({ choices: [{ ...bone }] })],
      ["more than 4 choices", round({ choices: [{ ...bone }, { ...wolf }, { ...whale },
        { id: "creature.embermoth", name: "Embermoth", art: "/assets/moth.webp" },
        { id: "creature.jackalope", name: "Jackalope", art: "/assets/hare.webp" }] })],
      ["duplicate choice ids", round({ choices: [{ ...bone }, { ...wolf }, { ...wolf, name: "Cinder Wolf II" }] })],
      ["duplicate non-null choice art", round({ choices: [{ ...bone }, { ...wolf }, { ...whale, art: wolf.art }] })],
      ["target absent from choices", round({ choices: [{ ...wolf }, { ...whale }] })],
      ["target duplicated in choices", round({ choices: [{ ...bone }, { ...bone }, { ...wolf }] })],
      ["empty target name", round({ target: { ...bone, name: "", fact: FACT } })],
      ["blank target name", round({ target: { ...bone, name: "   ", fact: FACT } })],
      ["empty target fact", round({ target: { ...bone, fact: "" } })],
      ["blank target fact", round({ target: { ...bone, fact: "  " } })],
      ["no clues", round({ clues: [] })],
      ["a blank clue", round({ clues: [CLUES[0]!, "  "] })],
      ["a clue naming the target", round({ clues: ["I am a Bone Crawler."] })],
      ["a clue naming the target case-insensitively", round({ clues: ["I am a bOnE cRaWlEr."] })],
    ])("refuses invalid-round: %s", (_label, bad) => {
      expect(startWhoAmI(bad)).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses invalid-round rather than throwing on a malformed round", () => {
      expect(startWhoAmI(null as never)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI({} as never)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmI({ target: { ...bone, fact: FACT }, choices: "no", clues: CLUES } as never))
        .toEqual({ ok: false, reason: "invalid-round" });
    });
  });

  describe("revealWhoAmIClue", () => {
    it("reveals a clue and then more of the picture on successive taps", () => {
      const r = startWhoAmI(round());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      let s = r.state;
      const reveals = [s.pictureReveal];
      // clues.length = 2, so the cap is 3 stages: clue, clue, then picture.
      for (let stage = 1; stage <= 3; stage++) {
        s = revealWhoAmIClue(s);
        expect(s.revealStage).toBe(stage);
        expect(s.revealedClues).toBe(Math.min(stage, 2));
        expect(s.revealedClueTexts).toEqual(CLUES.slice(0, Math.min(stage, 2)));
        expect(s.pictureReveal).toBeGreaterThan(reveals[reveals.length - 1]!);
        expect(s.pictureReveal).toBeLessThan(1);
        reveals.push(s.pictureReveal);
      }
      expect(s.revealedClues).toBe(2);
      // At the cap further taps are inert.
      const capped = revealWhoAmIClue(s);
      expect(capped).toBe(s);
      expect(capped.revealStage).toBe(3);
    });

    it("caps at clues.length + 1 stages for a single-clue round", () => {
      const r = startWhoAmI(round({ clues: [CLUES[0]!] }));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      let s = revealWhoAmIClue(r.state);
      expect(s.revealStage).toBe(1);
      expect(s.revealedClues).toBe(1);
      s = revealWhoAmIClue(s);
      expect(s.revealStage).toBe(2);
      expect(s.revealedClues).toBe(1);
      expect(s.pictureReveal).toBeLessThan(1);
      expect(revealWhoAmIClue(s)).toBe(s);
    });
  });

  describe("guessWhoAmI", () => {
    it("records a wrong guess once and allows another try", () => {
      const r = startWhoAmI(round());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const wrong = revealWhoAmIClue(r.state);
      const guessed = guessWhoAmI(wrong, wolf.id);
      expect(guessed.guesses).toEqual([wolf.id]);
      expect(guessed.solved).toBe(false);
      expect(guessed.phase).toBe("guessing");
      // Repeated wrong guess changes nothing.
      expect(guessWhoAmI(guessed, wolf.id)).toBe(guessed);
      // An unknown id changes nothing.
      expect(guessWhoAmI(guessed, "creature.nowhere")).toBe(guessed);
      // Another wrong choice is recorded, and the round can still be solved.
      const second = guessWhoAmI(guessed, whale.id);
      expect(second.guesses).toEqual([wolf.id, whale.id]);
      const solved = guessWhoAmI(second, bone.id);
      expect(solved.solved).toBe(true);
      expect(solved.phase).toBe("solved");
    });

    it("solves on an immediate correct guess, before any clue", () => {
      const r = startWhoAmI(round());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const solved = guessWhoAmI(r.state, bone.id);
      expect(solved.solved).toBe(true);
      expect(solved.phase).toBe("solved");
      expect(solved.pictureReveal).toBe(1);
      expect(whoAmIMysteryLabel(solved)).toContain(bone.name);
      expect(whoAmICelebration(solved)).toEqual({ name: bone.name, art: bone.art, fact: FACT });
    });

    it("is inert after solving, for guesses and reveals alike", () => {
      const r = startWhoAmI(round());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const solved = guessWhoAmI(r.state, bone.id);
      expect(revealWhoAmIClue(solved)).toBe(solved);
      expect(guessWhoAmI(solved, wolf.id)).toBe(solved);
      expect(guessWhoAmI(solved, bone.id)).toBe(solved);
      expect(solved.guesses).toEqual([]);
    });
  });

  describe("replay", () => {
    it("replays as a fresh round after solving", () => {
      const first = startWhoAmI(round());
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      const solved = play(first.state);
      expect(solved.solved).toBe(true);
      const second = startWhoAmI(round());
      expect(second.ok).toBe(true);
      if (!second.ok) return;
      expect(second.state).toEqual(first.state);
      expect(second.state.solved).toBe(false);
      expect(second.state.revealStage).toBe(0);
      expect(second.state.pictureReveal).toBe(0);
      expect(whoAmICelebration(second.state)).toBeNull();
    });
  });

  describe("startWhoAmIFrom808", () => {
    it("adapts a #808 round plus the caller's Field Guide fact", () => {
      const built = buildWhoAmIRound({
        creatures: [bone, wolf, whale],
        random: () => 0,
      });
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const snapshot = JSON.parse(JSON.stringify(built));
      const r = startWhoAmIFrom808(built, FACT);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const target = built.choices.find((c) => c.id === built.targetId)!;
      expect(r.state.targetId).toBe(built.targetId);
      expect(r.state.target).toEqual({ ...target, fact: FACT });
      expect(r.state.choiceIds).toEqual(built.choices.map((c) => c.id));
      expect(r.state.clues).toEqual(built.clues);
      // Inputs unmutated.
      expect(JSON.parse(JSON.stringify(built))).toEqual(snapshot);
    });

    it.each([
      ["built.ok is not true", { ok: false as const, reason: "ambiguous" }, FACT],
      ["the target is absent from choices", { ok: true as const, targetId: bone.id,
        clues: CLUES, choices: [{ ...wolf }, { ...whale }] }, FACT],
      ["the target is duplicated in choices", { ok: true as const, targetId: bone.id,
        clues: CLUES, choices: [{ ...bone }, { ...bone }, { ...wolf }] }, FACT],
      ["the fact is empty", { ok: true as const, targetId: bone.id,
        clues: CLUES, choices: [{ ...bone }, { ...wolf }] }, ""],
      ["the fact is blank", { ok: true as const, targetId: bone.id,
        clues: CLUES, choices: [{ ...bone }, { ...wolf }] }, "   "],
      ["the clues name the target", { ok: true as const, targetId: bone.id,
        clues: ["I am a Bone Crawler."], choices: [{ ...bone }, { ...wolf }] }, FACT],
    ])("refuses invalid-round (never throws): %s", (_label, built, fact) => {
      expect(startWhoAmIFrom808(built as never, fact)).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("refuses invalid-round on a malformed built value", () => {
      expect(startWhoAmIFrom808(null as never, FACT)).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808({ ok: true } as never, FACT)).toEqual({ ok: false, reason: "invalid-round" });
    });
  });

  describe("cached art and no narration", () => {
    it("plays every round with no art cached and no network or narration", () => {
      // A round whose pictures are not downloaded (art: null) must play the
      // same, and nothing in a round fetches or narrates: stub fetch to fail
      // loudly and play a full round anyway.
      const fetchStub = vi.fn(() => { throw new Error("network is not available in a round"); });
      vi.stubGlobal("fetch", fetchStub);
      try {
        const noArt = (p: WhoAmIPicture): WhoAmIPicture => ({ ...p, art: null });
        const r = startWhoAmI(round({
          target: { ...noArt(bone), fact: FACT },
          choices: [noArt(bone), noArt(wolf), noArt(whale)],
        }));
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        let s = r.state;
        const seen: number[] = [s.pictureReveal];
        for (let i = 0; i < s.clues.length + 1; i++) {
          s = revealWhoAmIClue(s);
          expect(s.pictureReveal).toBeGreaterThan(seen[seen.length - 1]!);
          expect(s.pictureReveal).toBeLessThan(1);
          seen.push(s.pictureReveal);
        }
        const solved = guessWhoAmI(s, bone.id);
        expect(solved.solved).toBe(true);
        expect(solved.pictureReveal).toBe(1);
        expect(whoAmICelebration(solved)).toEqual({ name: bone.name, art: null, fact: FACT });
        expect(fetchStub).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it("exposes the state fields the shell reads", () => {
    const r = startWhoAmI(round());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s: WhoAmIState = r.state;
    for (const key of ["targetId", "choiceIds", "clues", "revealStage", "revealedClues",
      "pictureReveal", "guesses", "solved", "phase"] as const) {
      expect(s).toHaveProperty(key);
    }
    expect(s.phase).toBe("guessing");
    expect(started(s).choiceIds).toHaveLength(3);
  });
});
