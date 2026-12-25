import { afterEach, describe, expect, it, vi } from "vitest";
import {
  guessWhoAmI,
  revealWhoAmIClue,
  startWhoAmI,
  startWhoAmIFrom808,
  whoAmICelebration,
  whoAmIMysteryLabel,
  type State,
  type WhoAmIRound,
} from "./who-am-i-reveal";
import { buildWhoAmIRound } from "./who-am-i";

const bone = { id: "creature.bone_crawler", name: "Bone Crawler", art: "/bone.png" };
const wolf = { id: "creature.cinder_wolf", name: "Cinder Wolf", art: "/wolf.png" };
const whale = { id: "creature.cloud_whale", name: "Cloud Whale", art: "/whale.png" };
const FACT = "Bone crawlers shed their shell as they grow.";
const CLUES = [
  "I build a protective shell from loose fossil fragments.",
  "When I outgrow my shell, a younger one moves in.",
];

/** A fresh round each call, so no test shares input with another. */
const round = (): WhoAmIRound => ({
  target: { ...bone, fact: FACT },
  choices: [wolf, bone, whale].map((c) => ({ ...c })),
  clues: [...CLUES],
});

function startOk(r: unknown): State {
  const s = startWhoAmI(r as WhoAmIRound);
  if (!s.ok) throw new Error(`refused: ${s.reason}`);
  return s.state;
}

const refused = { ok: false, reason: "invalid-round" };

afterEach(() => vi.unstubAllGlobals());

describe("who am i reveal (#809)", () => {
  it("starts at stage 0 with nothing revealed, a neutral label and no celebration", () => {
    const s = startOk(round());
    expect(s).toMatchObject({
      targetId: bone.id,
      choiceIds: [wolf.id, bone.id, whale.id],
      revealStage: 0,
      revealedClues: 0,
      pictureReveal: 0,
      guesses: [],
      solved: false,
      phase: "guessing",
    });
    const label = whoAmIMysteryLabel(s);
    for (const secret of [bone.name, "bone", "crawler", "bone_crawler", "creature", bone.art]) {
      expect(label.toLowerCase()).not.toContain(secret.toLowerCase());
    }
    expect(whoAmICelebration(s)).toBeNull();
  });

  it("labels each answer button with its creature name", () => {
    const s = startOk(round());
    expect(s.choices.map((c) => [c.id, c.name])).toEqual([
      [wolf.id, wolf.name],
      [bone.id, bone.name],
      [whale.id, whale.name],
    ]);
  });

  it("refuses an invalid round with invalid-round, and never throws", () => {
    const cases: Array<[string, unknown]> = [
      ["one choice", { ...round(), choices: [bone] }],
      ["five choices", { ...round(), choices: [bone, wolf, whale, { ...wolf, id: "a", art: "/a.png" }, { ...wolf, id: "b", art: "/b.png" }] }],
      ["duplicate choice id", { ...round(), choices: [bone, { ...wolf, id: bone.id, art: "/x.png" }] }],
      ["duplicate non-null art", { ...round(), choices: [bone, { ...wolf, art: bone.art }] }],
      ["target absent from choices", { ...round(), choices: [wolf, whale] }],
      ["target duplicated in choices", { ...round(), choices: [bone, { ...bone, art: "/other.png" }] }],
      ["empty target name", { ...round(), target: { ...bone, name: "", fact: FACT } }],
      ["blank target name", { ...round(), target: { ...bone, name: "   ", fact: FACT } }],
      ["empty fact", { ...round(), target: { ...bone, fact: "" } }],
      ["blank fact", { ...round(), target: { ...bone, fact: "   " } }],
      ["no clues", { ...round(), clues: [] }],
      ["blank clue", { ...round(), clues: [CLUES[0], "   "] }],
      ["empty clue", { ...round(), clues: [""] }],
      ["non-string clue", { ...round(), clues: [42] }],
      ["clue with the name", { ...round(), clues: ["I am a Bone Crawler of the hills."] }],
      ["clue with the name in other case", { ...round(), clues: ["I am a BONE CRAWLER."] }],
      ["clues not an array", { ...round(), clues: "a clue" }],
      ["choices not an array", { ...round(), choices: "x" }],
      ["target not an object", { ...round(), target: "bone" }],
      ["round missing", undefined],
      ["round null", null],
      ["round a string", "round"],
    ];
    for (const [label, input] of cases) {
      expect(() => startWhoAmI(input as WhoAmIRound), label).not.toThrow();
      expect(startWhoAmI(input as WhoAmIRound), label).toEqual(refused);
    }
  });

  it("accepts two and four choices", () => {
    const extra = [
      { id: "creature.x", name: "Xylo", art: "/x.png" },
      { id: "creature.y", name: "Yarrow", art: "/y.png" },
    ];
    expect(startWhoAmI({ ...round(), choices: [bone, wolf] }).ok).toBe(true);
    expect(startWhoAmI({ ...round(), choices: [bone, wolf, whale, extra[0]!] }).ok).toBe(true);
  });

  it("plays with missing art: a null picture on the target and on the distractors", () => {
    const noArt = { ...round(), target: { ...bone, art: null, fact: FACT }, choices: [{ ...bone, art: null }, { ...wolf, art: null }] };
    const s = startOk(noArt);
    const won = guessWhoAmI(revealWhoAmIClue(s), bone.id);
    expect(whoAmICelebration(won)).toEqual({ name: bone.name, art: null, fact: FACT });
  });

  it("does not mutate the input round, however far the round is played", () => {
    const input = round();
    const before = JSON.stringify(input);
    const s = startOk(input);
    let play = revealWhoAmIClue(s);
    play = guessWhoAmI(play, wolf.id);
    play = revealWhoAmIClue(play);
    play = guessWhoAmI(play, bone.id);
    expect(play.phase).toBe("solved");
    expect(JSON.stringify(input)).toBe(before);
  });

  it("reveals one clue and a little more of the picture per tap, then stops at the cap", () => {
    let s = startOk(round());
    expect(s.clues).toHaveLength(2);

    s = revealWhoAmIClue(s);
    expect(s).toMatchObject({ revealStage: 1, revealedClues: 1 });
    expect(s.pictureReveal).toBeGreaterThan(0);
    expect(s.pictureReveal).toBeLessThan(1);

    s = revealWhoAmIClue(s);
    expect(s).toMatchObject({ revealStage: 2, revealedClues: 2 });

    s = revealWhoAmIClue(s);
    // Stage 3 is the last stage (clues.length + 1): the picture shows, the clues stop at 2.
    expect(s).toMatchObject({ revealStage: 3, revealedClues: 2, phase: "guessing" });
    expect(s.pictureReveal).toBeLessThan(1);

    const capped = revealWhoAmIClue(s);
    expect(capped).toBe(s);
  });

  it("raises the picture strictly through every stage and keeps it below 1 until solved", () => {
    const many = { ...round(), clues: ["First clue about my shell.", "Second clue about my bones.", "Third clue about my tail."] };
    let s = startOk(many);
    const levels = [s.pictureReveal];
    for (let i = 0; i < many.clues.length + 1; i++) {
      s = revealWhoAmIClue(s);
      levels.push(s.pictureReveal);
      expect(s.revealedClues).toBe(Math.min(s.revealStage, many.clues.length));
    }
    for (let i = 1; i < levels.length; i++) expect(levels[i]!).toBeGreaterThan(levels[i - 1]!);
    expect(levels.every((l, i) => (i === 0 ? l === 0 : l > 0 && l < 1))).toBe(true);
    expect(s.revealStage).toBe(many.clues.length + 1);
  });

  it("records a wrong guess once, lets play go on, and counts a repeat as nothing", () => {
    const start = startOk(round());
    const wrong = guessWhoAmI(start, wolf.id);
    expect(wrong).toMatchObject({ guesses: [wolf.id], phase: "guessing", solved: false, pictureReveal: 0 });

    const repeat = guessWhoAmI(wrong, wolf.id);
    expect(repeat).toBe(wrong);

    const revealed = revealWhoAmIClue(wrong);
    expect(revealed.revealStage).toBe(1);

    const solved = guessWhoAmI(revealed, bone.id);
    expect(solved.phase).toBe("solved");
  });

  it("keeps each wrong choice once, in the order it was guessed", () => {
    let s = startOk(round());
    s = guessWhoAmI(s, whale.id);
    s = guessWhoAmI(s, wolf.id);
    s = guessWhoAmI(s, whale.id);
    expect(s.guesses).toEqual([whale.id, wolf.id]);
  });

  it("changes nothing for an id that is not a choice", () => {
    const s = startOk(round());
    expect(guessWhoAmI(s, "creature.nope")).toBe(s);
    expect(guessWhoAmI(revealWhoAmIClue(s), "")).toEqual(revealWhoAmIClue(s));
  });

  it("solves at once on an immediate right guess, before any reveal", () => {
    const s = guessWhoAmI(startOk(round()), bone.id);
    expect(s).toMatchObject({ phase: "solved", solved: true, pictureReveal: 1, revealStage: 0, revealedClues: 0 });
    expect(whoAmICelebration(s)).toEqual({ name: bone.name, art: bone.art, fact: FACT });
  });

  it("celebrates the full creature, its name and the Field Guide fact once solved", () => {
    let s = startOk(round());
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, wolf.id);
    s = guessWhoAmI(s, bone.id);
    expect(whoAmICelebration(s)).toEqual({ name: "Bone Crawler", art: "/bone.png", fact: FACT });
    expect(whoAmIMysteryLabel(s)).toContain("Bone Crawler");
  });

  it("returns no celebration while guessing, at every reveal stage and after a wrong guess", () => {
    let s = startOk(round());
    expect(whoAmICelebration(s)).toBeNull();
    for (let i = 0; i < 3; i++) {
      s = revealWhoAmIClue(s);
      expect(whoAmICelebration(s)).toBeNull();
    }
    expect(whoAmICelebration(guessWhoAmI(s, wolf.id))).toBeNull();
  });

  it("makes reveals and guesses inert once solved", () => {
    const solved = guessWhoAmI(revealWhoAmIClue(startOk(round())), bone.id);
    expect(revealWhoAmIClue(solved)).toBe(solved);
    expect(guessWhoAmI(solved, wolf.id)).toBe(solved);
    expect(guessWhoAmI(solved, bone.id)).toBe(solved);
  });

  it("keeps the mystery label neutral until solved", () => {
    let s = startOk(round());
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, wolf.id);
    expect(whoAmIMysteryLabel(s)).toBe(whoAmIMysteryLabel(startOk(round())));
  });

  it("replays cleanly: a fresh start after a solve, with nothing carried over", () => {
    const input = round();
    const first = startOk(input);
    const solved = guessWhoAmI(revealWhoAmIClue(guessWhoAmI(first, wolf.id)), bone.id);
    expect(solved.phase).toBe("solved");

    const replay = startOk(input);
    expect(replay).toMatchObject({ revealStage: 0, revealedClues: 0, pictureReveal: 0, guesses: [], solved: false, phase: "guessing" });
    expect(whoAmICelebration(replay)).toBeNull();
    expect(replay).toEqual(startOk(round()));
    // The solved state is a value, not shared with the replay.
    expect(solved.phase).toBe("solved");
  });

  it("plays a full round with no fetch and no narration", () => {
    const fetchSpy = vi.fn(() => { throw new Error("no network in a round"); });
    const speakSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("speechSynthesis", { speak: speakSpy });
    let s = startOk(round());
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, wolf.id);
    s = revealWhoAmIClue(s);
    s = guessWhoAmI(s, bone.id);
    expect(s.phase).toBe("solved");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();
  });

  describe("startWhoAmIFrom808", () => {
    const built = () => ({ ok: true as const, targetId: bone.id, clues: [...CLUES], choices: [wolf, bone, whale].map((c) => ({ ...c })) });

    it("behaves exactly as startWhoAmI on the matching choice, keeping choice order and clues", () => {
      const b = built();
      const adapted = startWhoAmIFrom808(b, FACT);
      const direct = startWhoAmI({ target: { ...bone, fact: FACT }, choices: b.choices, clues: b.clues });
      expect(adapted).toEqual(direct);
      expect(adapted.ok && adapted.state.choiceIds).toEqual([wolf.id, bone.id, whale.id]);
      expect(adapted.ok && adapted.state.clues).toEqual(CLUES);
    });

    it("does not mutate the built round", () => {
      const b = built();
      const before = JSON.stringify(b);
      startWhoAmIFrom808(b, FACT);
      expect(JSON.stringify(b)).toBe(before);
    });

    it("refuses with invalid-round when the built round is not ok, the target is absent or duplicated, or the fact is blank", () => {
      expect(startWhoAmIFrom808({ ok: false, reason: "too-few-finds" }, FACT)).toEqual(refused);
      expect(startWhoAmIFrom808({ ...built(), targetId: "creature.missing" }, FACT)).toEqual(refused);
      expect(startWhoAmIFrom808({ ...built(), choices: [wolf, bone, { ...bone, art: "/b2.png" }] }, FACT)).toEqual(refused);
      expect(startWhoAmIFrom808(built(), "")).toEqual(refused);
      expect(startWhoAmIFrom808(built(), "   ")).toEqual(refused);
    });

    it("never throws on malformed input", () => {
      for (const bad of [null, undefined, 42, {}, { ok: true }, { ok: true, targetId: bone.id, choices: null, clues: CLUES }]) {
        expect(() => startWhoAmIFrom808(bad as never, FACT)).not.toThrow();
        expect(startWhoAmIFrom808(bad as never, FACT)).toEqual(refused);
      }
    });

    it("starts a round from #808's real round builder, and plays it", () => {
      const creatures = [bone, wolf, whale];
      const r = buildWhoAmIRound({ creatures, random: () => 0 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const started = startWhoAmIFrom808(r, FACT);
      expect(started.ok).toBe(true);
      if (!started.ok) return;
      const solved = guessWhoAmI(startOk(round()), bone.id);
      expect(solved.phase).toBe("solved");
      const won = guessWhoAmI(revealWhoAmIClue(started.state), r.targetId);
      expect(won.phase).toBe("solved");
      expect(whoAmICelebration(won)).toEqual({
        name: creatures.find((c) => c.id === r.targetId)!.name,
        art: creatures.find((c) => c.id === r.targetId)!.art,
        fact: FACT,
      });
    });
  });
});
