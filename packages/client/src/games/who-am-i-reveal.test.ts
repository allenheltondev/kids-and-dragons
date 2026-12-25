import { afterEach, describe, expect, it, vi } from "vitest";
import { buildWhoAmIRound } from "./who-am-i";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmICelebration,
  whoAmIChoiceButtons,
  whoAmIMysteryLabel,
  type WhoAmIRound,
  type WhoAmIState,
} from "./who-am-i-reveal";

const bone = { id: "creature.bone_crawler", name: "Bone Crawler", art: "/bone.png" };
const wolf = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/wolf.png" };
const whale = { id: "creature.cloud_whale", name: "Cloud Whale", art: "/whale.png" };
const fact = "Bone Crawlers shed their shells as they grow.";

function round(overrides: Partial<WhoAmIRound> = {}): WhoAmIRound {
  return {
    target: { ...bone, fact },
    choices: [bone, wolf, whale],
    clues: ["I build a protective shell from loose fossil fragments.", "When I outgrow my shell, a younger one moves in."],
    ...overrides,
  };
}

function started(r: WhoAmIRound = round()): WhoAmIState {
  const result = startWhoAmI(r);
  if (!result.ok) throw new Error("expected a valid round");
  return result.state;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("who am i reveal: start (#809)", () => {
  it("starts at stage 0 with nothing revealed, a neutral label and no celebration", () => {
    const s = started();
    expect(s.targetId).toBe(bone.id);
    expect(s.choiceIds).toEqual([bone.id, wolf.id, whale.id]);
    expect(s.revealStage).toBe(0);
    expect(s.revealedClues).toBe(0);
    expect(s.pictureReveal).toBe(0);
    expect(s.guesses).toEqual([]);
    expect(s.solved).toBe(false);
    expect(s.phase).toBe("guessing");
    expect(whoAmICelebration(s)).toBeNull();
  });

  it("keeps the mystery label neutral: no name, id slug or art path", () => {
    const label = whoAmIMysteryLabel(started());
    const lower = label.toLowerCase();
    expect(lower).not.toContain("bone");
    expect(lower).not.toContain("crawler");
    expect(lower).not.toContain("creature");
    expect(lower).not.toContain("bone_crawler");
    expect(label).not.toContain("/bone.png");
  });

  it("refuses with invalid-round and never throws", () => {
    const bad: unknown[] = [
      undefined,
      null,
      "nope",
      round({ choices: [bone] }),
      round({ choices: [bone, wolf, whale, { id: "creature.x", name: "X", art: "/x.png" }, { id: "creature.y", name: "Y", art: "/y.png" }] }),
      round({ choices: [bone, { ...bone, name: "Copy" }] }),
      round({ choices: [bone, { id: bone.id, name: "Bone Copy", art: "/copy.png" }] }),
      round({ choices: [bone, wolf, { id: "creature.z", name: "Z", art: "/wolf.png" }] }),
      round({ choices: [wolf, whale] }),
      round({ choices: [bone, bone] }),
      round({ target: { ...bone, name: "   ", fact } }),
      round({ target: { ...bone, fact: "  " } }),
      round({ clues: [] }),
      round({ clues: ["A fine clue.", "   "] }),
      round({ clues: ["I am a BONE CRAWLER, sadly."] }),
      round({ clues: ["Hello bone   crawler!"] }),
    ];
    for (const r of bad) {
      expect(startWhoAmI(r as WhoAmIRound)).toEqual({ ok: false, reason: "invalid-round" });
    }
  });

  it("plays with a missing picture (art null) and with two to four choices", () => {
    const noArt = { ...bone, art: null };
    expect(startWhoAmI(round({ target: { ...noArt, fact }, choices: [noArt, { ...wolf, art: null }] })).ok).toBe(true);
    const four = [bone, wolf, whale, { id: "creature.fox", name: "Silver Fox", art: "/fox.png" }];
    expect(startWhoAmI(round({ choices: four })).ok).toBe(true);
  });

  it("does not mutate the round it was given", () => {
    const r = round();
    const before = structuredClone(r);
    const s = started(r);
    guessWhoAmI(revealWhoAmIClue(s), wolf.id);
    expect(r).toEqual(before);
  });
});

describe("who am i reveal: clues and picture stages (#809)", () => {
  it("advances one stage per tap, revealing a clue and more of the picture", () => {
    let s = started();
    const seen: { stage: number; clues: number; picture: number }[] = [];
    for (let i = 0; i < 3; i++) {
      s = revealWhoAmIClue(s);
      seen.push({ stage: s.revealStage, clues: s.revealedClues, picture: s.pictureReveal });
    }
    expect(seen.map((x) => x.stage)).toEqual([1, 2, 3]);
    expect(seen.map((x) => x.clues)).toEqual([1, 2, 2]);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.picture).toBeGreaterThan(seen[i - 1]!.picture);
    for (const x of seen) expect(x.picture).toBeLessThan(1);
    expect(s.solved).toBe(false);
  });

  it("caps reveals at clues.length + 1 and changes nothing after the cap", () => {
    let s = started();
    for (let i = 0; i < 3; i++) s = revealWhoAmIClue(s);
    expect(revealWhoAmIClue(s)).toBe(s);
  });

  it("is inert in a one-clue round after its cap", () => {
    let s = started(round({ clues: ["I swim the rivers with a long tail."] }));
    s = revealWhoAmIClue(s);
    expect(s.revealStage).toBe(1);
    expect(s.revealedClues).toBe(1);
    expect(s.pictureReveal).toBeLessThan(1);
    s = revealWhoAmIClue(s);
    expect(s.revealStage).toBe(2);
    expect(s.revealedClues).toBe(1);
    expect(revealWhoAmIClue(s)).toBe(s);
  });

  it("updates the neutral label with progress but never names the creature", () => {
    let s = started();
    s = revealWhoAmIClue(s);
    expect(whoAmIMysteryLabel(s)).toBe("Mystery picture, 1 of 2 clues shown.");
    expect(whoAmIMysteryLabel(s)).not.toContain("Bone");
  });
});

describe("who am i reveal: guesses, retries and success (#809)", () => {
  it("records a wrong guess once and keeps playing", () => {
    let s = started();
    s = guessWhoAmI(s, wolf.id);
    expect(s.guesses).toEqual([wolf.id]);
    expect(s.solved).toBe(false);
    expect(s.phase).toBe("guessing");
    expect(whoAmICelebration(s)).toBeNull();
  });

  it("allows another try after a wrong guess, then a correct guess solves", () => {
    let s = started();
    s = guessWhoAmI(s, wolf.id);
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, whale.id);
    expect(s.guesses).toEqual([wolf.id, whale.id]);
    s = guessWhoAmI(s, bone.id);
    expect(s.solved).toBe(true);
    expect(s.phase).toBe("solved");
    expect(s.pictureReveal).toBe(1);
  });

  it("leaves repeated wrong guesses and unknown ids unchanged", () => {
    const s = guessWhoAmI(started(), wolf.id);
    expect(guessWhoAmI(s, wolf.id)).toBe(s);
    expect(guessWhoAmI(s, "creature.dragon")).toBe(s);
    expect(guessWhoAmI(s, "")).toBe(s);
  });

  it("solves immediately when the first guess is right, before any reveal", () => {
    const s = guessWhoAmI(started(), bone.id);
    expect(s.solved).toBe(true);
    expect(s.phase).toBe("solved");
    expect(s.revealStage).toBe(0);
    expect(s.pictureReveal).toBe(1);
    expect(s.guesses).toEqual([]);
  });

  it("celebrates with the full creature, its name and its Field Guide fact", () => {
    const s = guessWhoAmI(started(), bone.id);
    expect(whoAmICelebration(s)).toEqual({ name: "Bone Crawler", art: "/bone.png", fact });
    expect(whoAmIMysteryLabel(s)).toBe("It is the Bone Crawler!");
  });

  it("freezes after solving: guesses and reveals are inert", () => {
    const solved = guessWhoAmI(revealWhoAmIClue(started()), bone.id);
    expect(revealWhoAmIClue(solved)).toBe(solved);
    expect(guessWhoAmI(solved, wolf.id)).toBe(solved);
    expect(guessWhoAmI(solved, bone.id)).toBe(solved);
  });
});

describe("who am i reveal: replay and cached art (#809)", () => {
  it("replays as a fresh round with nothing carried over", () => {
    const first = guessWhoAmI(revealWhoAmIClue(started()), bone.id);
    const again = started();
    expect(again.revealStage).toBe(0);
    expect(again.solved).toBe(false);
    expect(again.guesses).toEqual([]);
    expect(first.solved).toBe(true);
  });

  it("runs a full round with no network and with null art, without narration fields", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("no fetch");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const noArt = { ...bone, art: null };
    let s = started(round({ target: { ...noArt, fact }, choices: [noArt, wolf] }));
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, wolf.id);
    s = guessWhoAmI(s, noArt.id);
    expect(whoAmICelebration(s)).toEqual({ name: "Bone Crawler", art: null, fact });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(Object.keys(s)).not.toContain("narration");
    expect(Object.keys(s)).not.toContain("audio");
  });
});

describe("who am i reveal: answer buttons (#809)", () => {
  it("labels every answer with its creature name, in order, and marks wrong guesses", () => {
    let s = started();
    s = guessWhoAmI(s, wolf.id);
    expect(whoAmIChoiceButtons(s)).toEqual([
      { id: bone.id, label: "Bone Crawler", art: "/bone.png", wrong: false },
      { id: wolf.id, label: "Cinder Wolf", art: "/wolf.png", wrong: true },
      { id: whale.id, label: "Cloud Whale", art: "/whale.png", wrong: false },
    ]);
  });
});

describe("who am i reveal: adapter from #808 (#809)", () => {
  const built = {
    ok: true as const,
    targetId: bone.id,
    clues: ["I build a protective shell from loose fossil fragments."],
    choices: [wolf, bone, whale],
  };

  it("behaves exactly as startWhoAmI on the matching choice with the fact", () => {
    const via = startWhoAmIFrom808(built, fact);
    const direct = startWhoAmI({ target: { ...bone, fact }, choices: built.choices, clues: built.clues });
    expect(via).toEqual(direct);
    expect(via.ok && via.state.choiceIds).toEqual([wolf.id, bone.id, whale.id]);
  });

  it("works with a real #808 round", () => {
    const creatures = [bone, wolf, whale];
    const r = buildWhoAmIRound({ creatures, random: () => 0 });
    const result = startWhoAmIFrom808(r, fact);
    expect(result.ok).toBe(true);
    if (r.ok && result.ok) {
      expect(result.state.choiceIds).toEqual(r.choices.map((c) => c.id));
      expect(result.state.clues).toEqual(r.clues);
    }
  });

  it("refuses an unbuilt round, a blank fact, or a target absent or duplicated", () => {
    const refused = { ok: false, reason: "too-few-finds" } as const;
    expect(startWhoAmIFrom808(refused, fact)).toEqual({ ok: false, reason: "invalid-round" });
    expect(startWhoAmIFrom808(built, "   ")).toEqual({ ok: false, reason: "invalid-round" });
    expect(startWhoAmIFrom808({ ...built, targetId: "creature.missing" }, fact)).toEqual({ ok: false, reason: "invalid-round" });
    expect(startWhoAmIFrom808({ ...built, choices: [...built.choices, bone] }, fact)).toEqual({ ok: false, reason: "invalid-round" });
  });

  it("does not mutate its inputs", () => {
    const before = structuredClone(built);
    startWhoAmIFrom808(built, fact);
    expect(built).toEqual(before);
  });
});
