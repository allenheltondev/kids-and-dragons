import { describe, expect, it, vi } from "vitest";
import { buildWhoAmIRound } from "./who-am-i";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmICelebration,
  whoAmIMysteryLabel,
  whoAmIRevealedClues,
  type WhoAmIPicture,
  type WhoAmIState,
} from "./who-am-i-reveal";

const bone: WhoAmIPicture = { id: "creature.bone_crawler", name: "Bone Crawler", art: "/art/bone_crawler.webp" };
const wolf: WhoAmIPicture = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/art/cinder_wolf.webp" };
const whale: WhoAmIPicture = { id: "creature.cloud_whale", name: "Cloud Whale", art: "/art/cloud_whale.webp" };
const otter: WhoAmIPicture = { id: "creature.silver_otter", name: "Silver Otter", art: "/art/silver_otter.webp" };
const fact = "Bone Crawlers build a protective shell from loose fossil fragments.";
const clues = ["I build a protective shell from loose fragments.", "When I outgrow my shell, a younger one moves in."];

function round(overrides: {
  target?: WhoAmIPicture & { fact: string };
  choices?: WhoAmIPicture[];
  clues?: string[];
} = {}) {
  return {
    target: overrides.target ?? { ...bone, fact },
    choices: overrides.choices ?? [bone, wolf, whale],
    clues: overrides.clues ?? clues,
  };
}

function startOrThrow(r: ReturnType<typeof startWhoAmI>): WhoAmIState {
  if (!r.ok) throw new Error(`expected a valid round, got ${r.reason}`);
  return r.state;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

describe("who am i reveal (#809)", () => {
  it("starts at stage 0 with a neutral label and no celebration", () => {
    const state = startOrThrow(startWhoAmI(round()));
    expect(state.targetId).toBe(bone.id);
    expect(state.choiceIds).toEqual([bone.id, wolf.id, whale.id]);
    expect(state.clues).toEqual(clues);
    expect(state.revealStage).toBe(0);
    expect(state.revealedClues).toBe(0);
    expect(state.pictureReveal).toBe(0);
    expect(state.guesses).toEqual([]);
    expect(state.solved).toBe(false);
    expect(state.phase).toBe("guessing");
    expect(whoAmIRevealedClues(state)).toEqual([]);
    expect(whoAmICelebration(state)).toBeNull();
    const label = whoAmIMysteryLabel(state);
    expect(label.length).toBeGreaterThan(0);
    expect(label.toLowerCase()).not.toContain(bone.name.toLowerCase());
    expect(label).not.toContain(bone.id);
    expect(label).not.toContain(bone.art!);
  });

  it("refuses invalid rounds without throwing", () => {
    const refuse = (r: unknown) => expect(startWhoAmI(r as never)).toEqual({ ok: false, reason: "invalid-round" });
    refuse(round({ choices: [bone] })); // fewer than 2 choices
    refuse(round({ choices: [bone, wolf, whale, otter, { ...otter, id: "creature.x", art: "/art/x.webp" }] })); // more than 4
    refuse(round({ choices: [bone, wolf, wolf] })); // duplicate choice ids
    refuse(round({ choices: [bone, wolf, { ...whale, art: wolf.art }] })); // duplicate non-null choice art
    refuse(round({ target: { ...otter, fact } })); // target absent from the choices
    refuse(round({ choices: [bone, bone, whale] })); // target duplicated in the choices
    refuse(round({ target: { ...bone, name: "", fact } })); // empty target name
    refuse(round({ target: { ...bone, name: "   ", fact } })); // blank target name
    refuse(round({ target: { ...bone, fact: "" } })); // empty target fact
    refuse(round({ target: { ...bone, fact: "  " } })); // blank target fact
    refuse(round({ clues: [] })); // no clues
    refuse(round({ clues: ["", clues[1]!] })); // a blank clue
    refuse(round({ clues: ["   "] })); // a blank clue
    refuse(round({ clues: ["The Bone Crawler is shy.", clues[1]!] })); // a clue naming the target
    refuse(round({ clues: ["the BONE CRAWLER lives here."] })); // case-insensitive
    refuse(null); // malformed input never throws
    refuse({});
    refuse(round({ choices: "nope" as never }));
    refuse(round({ choices: [bone, "nope" as never, whale] }));
    refuse(round({ choices: [{ ...wolf, id: "" }, whale] }));
  });

  it("plays a round with missing art and duplicate null art", () => {
    const state = startOrThrow(startWhoAmI(round({
      target: { ...bone, art: null, fact },
      choices: [{ ...bone, art: null }, { ...wolf, art: null }, { ...whale, art: null }],
    })));
    expect(state.targetId).toBe(bone.id);
    expect(state.pictureReveal).toBe(0);
  });

  it("reveals every stage: a clue, then more of the picture, capped at clues.length + 1", () => {
    for (const clueList of [[clues[0]!], clues, [...clues, "I am slow but sure."]]) {
      let state = startOrThrow(startWhoAmI(round({ clues: clueList })));
      let previous = state.pictureReveal;
      for (let tap = 1; tap <= clueList.length + 1; tap++) {
        state = revealWhoAmIClue(state);
        expect(state.revealStage).toBe(tap);
        expect(state.revealedClues).toBe(Math.min(tap, clueList.length));
        expect(state.pictureReveal).toBeGreaterThan(previous);
        expect(state.pictureReveal).toBeLessThan(1);
        expect(state.phase).toBe("guessing");
        expect(whoAmICelebration(state)).toBeNull();
        previous = state.pictureReveal;
      }
      expect(whoAmIRevealedClues(state)).toEqual(clueList);
      // Further taps past the cap change nothing.
      expect(revealWhoAmIClue(state)).toBe(state);
    }
  });

  it("shows clues one at a time as the stages advance", () => {
    let state = startOrThrow(startWhoAmI(round()));
    state = revealWhoAmIClue(state);
    expect(whoAmIRevealedClues(state)).toEqual([clues[0]]);
    state = revealWhoAmIClue(state);
    expect(whoAmIRevealedClues(state)).toEqual(clues);
    state = revealWhoAmIClue(state); // the last tap reveals only more picture
    expect(whoAmIRevealedClues(state)).toEqual(clues);
  });

  it("records a wrong guess once and allows another try", () => {
    let state = startOrThrow(startWhoAmI(round()));
    state = guessWhoAmI(state, wolf.id);
    expect(state.guesses).toEqual([wolf.id]);
    expect(state.phase).toBe("guessing");
    expect(state.solved).toBe(false);
    expect(state.pictureReveal).toBe(0);
    // Repeated wrong and unknown ids change nothing.
    expect(guessWhoAmI(state, wolf.id)).toBe(state);
    expect(guessWhoAmI(state, "creature.nope")).toBe(state);
    expect(guessWhoAmI(state, 42 as never)).toBe(state);
    // A second wrong choice is recorded once too, and play continues.
    const second = guessWhoAmI(state, whale.id);
    expect(second.guesses).toEqual([wolf.id, whale.id]);
    expect(second.phase).toBe("guessing");
    // The correct guess still solves after the retries.
    const solved = guessWhoAmI(second, bone.id);
    expect(solved.phase).toBe("solved");
  });

  it("celebrates an immediate correct answer with the full creature, its name and a fact", () => {
    const state = startOrThrow(startWhoAmI(round()));
    const solved = guessWhoAmI(state, bone.id);
    expect(solved.solved).toBe(true);
    expect(solved.phase).toBe("solved");
    expect(solved.pictureReveal).toBe(1);
    expect(solved.guesses).toEqual([]);
    expect(whoAmIMysteryLabel(solved)).toContain(bone.name);
    expect(whoAmICelebration(solved)).toEqual({ name: bone.name, art: bone.art, fact });
  });

  it("keeps guesses and reveals inert after solving", () => {
    const solved = guessWhoAmI(startOrThrow(startWhoAmI(round())), bone.id);
    expect(revealWhoAmIClue(solved)).toBe(solved);
    expect(guessWhoAmI(solved, wolf.id)).toBe(solved);
    expect(guessWhoAmI(solved, bone.id)).toBe(solved);
    expect(guessWhoAmI(solved, "creature.nope")).toBe(solved);
    expect(whoAmICelebration(solved)).toEqual({ name: bone.name, art: bone.art, fact });
  });

  it("replays as a fresh round", () => {
    const first = startWhoAmI(round());
    const initial = startOrThrow(first);
    const solved = guessWhoAmI(revealWhoAmIClue(initial), bone.id);
    expect(solved.phase).toBe("solved");
    const replay = startWhoAmI(round());
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.state).toEqual(initial);
      expect(replay.state).not.toBe(initial);
      expect(replay.state.revealStage).toBe(0);
      expect(replay.state.guesses).toEqual([]);
      expect(replay.state.solved).toBe(false);
      expect(whoAmICelebration(replay.state)).toBeNull();
      expect(whoAmIMysteryLabel(replay.state)).toBe(whoAmIMysteryLabel(initial));
    }
  });

  it("never mutates the input round", () => {
    const input = round();
    const snapshot = JSON.parse(JSON.stringify(input));
    deepFreeze(input);
    let state = startOrThrow(startWhoAmI(input));
    state = revealWhoAmIClue(state);
    state = guessWhoAmI(state, wolf.id);
    state = guessWhoAmI(state, bone.id);
    expect(state.phase).toBe("solved");
    expect(input).toEqual(snapshot);
  });

  describe("adapter from #808", () => {
    const built = {
      ok: true as const,
      targetId: bone.id,
      clues,
      choices: [bone, wolf, whale],
    };

    it("refuses a failed #808 round, a blank fact, and an absent or duplicated target", () => {
      expect(startWhoAmIFrom808({ ok: false, reason: "ambiguous" }, fact))
        .toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(built, "")).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(built, "   ")).toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808({ ...built, targetId: otter.id }, fact))
        .toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808({ ...built, choices: [bone, bone, whale] }, fact))
        .toEqual({ ok: false, reason: "invalid-round" });
      expect(startWhoAmIFrom808(null as never, fact)).toEqual({ ok: false, reason: "invalid-round" });
    });

    it("behaves exactly as startWhoAmI with the target entry plus the fact", () => {
      const viaAdapter = startWhoAmIFrom808(built, fact);
      const direct = startWhoAmI({ target: { ...bone, fact }, choices: [bone, wolf, whale], clues });
      expect(viaAdapter).toEqual(direct);
      if (viaAdapter.ok) {
        expect(viaAdapter.state.choiceIds).toEqual([bone.id, wolf.id, whale.id]);
        expect(viaAdapter.state.clues).toEqual(clues);
      }
    });

    it("does not mutate the #808 result", () => {
      const input = deepFreeze({
        ok: true as const,
        targetId: bone.id,
        clues: [...clues],
        choices: [{ ...bone }, { ...wolf }, { ...whale }],
      });
      const snapshot = JSON.parse(JSON.stringify(input));
      const result = startWhoAmIFrom808(input, fact);
      expect(result.ok).toBe(true);
      expect(input).toEqual(snapshot);
    });

    it("accepts buildWhoAmIRound's return value and plays the round through", () => {
      const creatures = [bone, wolf, whale, otter];
      const built808 = buildWhoAmIRound({ creatures, random: () => 0 });
      const result = startWhoAmIFrom808(built808, fact);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.state.choiceIds).toEqual(built808.ok ? built808.choices.map((c) => c.id) : []);
      let state = result.state;
      for (let tap = 0; tap < state.clues.length + 1; tap++) state = revealWhoAmIClue(state);
      expect(state.revealStage).toBe(state.clues.length + 1);
      state = guessWhoAmI(state, state.targetId);
      expect(state.phase).toBe("solved");
      expect(whoAmICelebration(state)?.fact).toBe(fact);
    });
  });

  it("plays every round with cached art and no narration", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("the pure core never fetches");
    });
    vi.stubGlobal("fetch", fetchSpy);
    try {
      // Art paths resolve from the cache; the core only tracks the round.
      let state = startOrThrow(startWhoAmI(round()));
      for (let tap = 0; tap < state.clues.length + 1; tap++) state = revealWhoAmIClue(state);
      state = guessWhoAmI(state, wolf.id);
      state = guessWhoAmI(state, bone.id);
      expect(state.phase).toBe("solved");
      expect(whoAmICelebration(state)).toEqual({ name: bone.name, art: bone.art, fact });
      // Missing art plays the same way, with no narration involved.
      let noArt = startOrThrow(startWhoAmI(round({
        target: { ...bone, art: null, fact },
        choices: [{ ...bone, art: null }, { ...wolf, art: null }, { ...whale, art: null }],
      })));
      for (let tap = 0; tap < noArt.clues.length + 1; tap++) noArt = revealWhoAmIClue(noArt);
      noArt = guessWhoAmI(noArt, bone.id);
      expect(noArt.phase).toBe("solved");
      expect(whoAmICelebration(noArt)).toEqual({ name: bone.name, art: null, fact });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
