import { describe, expect, it } from "vitest";
import {
  exitWhatsMissing, finishWhatsMissingTransition, guessWhatsMissing, peekWhatsMissing,
  readyWhatsMissing, revealWhatsMissing, startWhatsMissing,
  whatsMissingChoices, whatsMissingProgress, whatsMissingScene,
} from "./whats-missing-play";
import type { Piece, WhatsMissingPlayRound, WhatsMissingState } from "./whats-missing-play";
import { createWhatsMissingRound } from "./whats-missing-scene";

const CAMP: Piece[] = [
  { id: "lantern", name: "Lantern", art: "/lantern.png", spot: "s0" },
  { id: "banner", name: "Banner", art: "/banner.png", spot: "s1" },
  { id: "blanket", name: "Blanket", art: "/blanket.png", spot: "s2" },
  { id: "wagon", name: "Wagon", art: "/wagon.png", spot: "s3" },
  { id: "drum", name: "Drum", art: "/drum.png", spot: "s4" },
];

const ids = (pieces: readonly Piece[]): string[] => pieces.map((p) => p.id);

function removalRound(removed: string[] = ["banner"]): WhatsMissingPlayRound {
  const before = CAMP.map((p) => ({ ...p }));
  return {
    before,
    after: before.filter((p) => !removed.includes(p.id)),
    changes: removed.map((id) => ({ kind: "removed" as const, pieceIds: [id], answerIds: [id] })),
    answers: [...removed],
  };
}

function movedRound(): WhatsMissingPlayRound {
  const before = CAMP.map((p) => ({ ...p }));
  return {
    before,
    after: before.map((p) => (p.id === "banner" ? { ...p, spot: "s9" } : { ...p })),
    changes: [{ kind: "moved" as const, pieceIds: ["banner"], answerIds: ["banner"], fromSpot: "s1", toSpot: "s9" }],
    answers: ["banner"],
  };
}

function swappedRound(): WhatsMissingPlayRound {
  const before = CAMP.map((p) => ({ ...p }));
  return {
    before,
    after: before.map((p) =>
      p.id === "lantern" ? { ...p, spot: "s1" } : p.id === "banner" ? { ...p, spot: "s0" } : { ...p }),
    changes: [{ kind: "swapped" as const, pieceIds: ["lantern", "banner"], answerIds: ["lantern", "banner"] }],
    answers: ["lantern", "banner"],
  };
}

function start(round: WhatsMissingPlayRound, options?: { reducedMotion?: boolean }): WhatsMissingState {
  const result = startWhatsMissing(round, options);
  if (!result.ok) throw new Error(`round refused: ${result.reason}`);
  return result.state;
}

/** Study -> transition -> finding. */
function finding(state: WhatsMissingState): WhatsMissingState {
  return finishWhatsMissingTransition(readyWhatsMissing(state));
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}

describe("startWhatsMissing", () => {
  it("starts in study with the goal set and nothing found yet", () => {
    const state = start(removalRound());
    expect(state.phase).toBe("study");
    expect(state.transition).toBe("cloud");
    expect(state.reducedMotion).toBe(false);
    expect(state.peeks).toBe(0);
    expect(state.found).toEqual([]);
    expect(state.guesses).toEqual([]);
    expect(typeof state.goal).toBe("string");
    expect(state.goal.length).toBeGreaterThan(0);
    expect(whatsMissingProgress(state)).toEqual({ found: 0, total: 1, complete: false });
  });

  it("uses a simple transition under reduced motion, the cloud otherwise", () => {
    const round = removalRound();
    expect(start(round, { reducedMotion: true }).transition).toBe("simple");
    expect(start(round, { reducedMotion: true }).reducedMotion).toBe(true);
    expect(start(round, { reducedMotion: false }).transition).toBe("cloud");
    expect(start(round).transition).toBe("cloud");
  });

  it("refuses a round with no changes or no answers", () => {
    expect(startWhatsMissing({ ...removalRound(), changes: [] })).toEqual({ ok: false, reason: "invalid-round" });
    expect(startWhatsMissing({ ...removalRound(), answers: [] })).toEqual({ ok: false, reason: "invalid-round" });
  });

  it("refuses duplicate answers", () => {
    expect(startWhatsMissing({ ...removalRound(), answers: ["banner", "banner"] }))
      .toEqual({ ok: false, reason: "invalid-round" });
  });

  it("refuses an answer absent from before", () => {
    expect(startWhatsMissing({ ...removalRound(), answers: ["dragon"] }))
      .toEqual({ ok: false, reason: "invalid-round" });
  });

  it("refuses a missing round instead of crashing", () => {
    expect(startWhatsMissing(null as unknown as WhatsMissingPlayRound))
      .toEqual({ ok: false, reason: "invalid-round" });
    expect(startWhatsMissing(undefined as unknown as WhatsMissingPlayRound))
      .toEqual({ ok: false, reason: "invalid-round" });
  });

  it("sets a goal before study that says what to look for and names no answer piece", () => {
    const rounds: [string, WhatsMissingPlayRound, string][] = [
      ["removal", removalRound(), "missing"],
      ["move", movedRound(), "tap what changed"],
      ["swap", swappedRound(), "tap what changed"],
    ];
    for (const [label, round, phrase] of rounds) {
      const state = start(round);
      expect(state.phase, label).toBe("study");
      expect(state.goal.toLowerCase(), label).toContain(phrase);
      for (const answerId of round.answers) {
        const piece = round.before.find((p) => p.id === answerId);
        expect(state.goal.toLowerCase(), `${label} names id ${answerId}`).not.toContain(answerId.toLowerCase());
        if (piece) {
          expect(state.goal.toLowerCase(), `${label} names ${piece.name}`).not.toContain(piece.name.toLowerCase());
        }
      }
    }
  });

  it("takes its own copy of the round at start", () => {
    const round = removalRound();
    const state = start(round);
    expect(state.round.before).not.toBe(round.before);
    expect(state.round.before[0]).not.toBe(round.before[0]);
    expect(state.round.answers).not.toBe(round.answers);
    expect(state.round.before).toEqual(round.before);
    // Later changes to the input reach neither the state nor its projections.
    const first = round.before[0];
    if (first) first.name = "Changed";
    round.answers.push("wagon");
    expect(whatsMissingScene(state)[0]?.name).toBe("Lantern");
    expect(whatsMissingProgress(state).total).toBe(1);
  });
});

describe("the phase machine", () => {
  it("ready moves study to transition, finish moves transition to finding", () => {
    const s0 = start(removalRound());
    const s1 = readyWhatsMissing(s0);
    expect(s1.phase).toBe("transition");
    const s2 = finishWhatsMissingTransition(s1);
    expect(s2.phase).toBe("finding");
  });

  it("ready and finish are inert outside their own phase", () => {
    const s0 = start(removalRound());
    const s1 = readyWhatsMissing(s0);
    const s2 = finishWhatsMissingTransition(s1);
    expect(readyWhatsMissing(s1)).toBe(s1);
    expect(readyWhatsMissing(s2)).toBe(s2);
    expect(finishWhatsMissingTransition(s0)).toBe(s0);
    expect(finishWhatsMissingTransition(s2)).toBe(s2);
  });

  it("peek returns to study, counts the peek and keeps found answers; Ready resumes", () => {
    let state = finding(start(swappedRound()));
    state = guessWhatsMissing(state, "lantern");
    expect(state.found).toEqual(["lantern"]);
    const wrong = guessWhatsMissing(state, "wagon");
    const peeked = peekWhatsMissing(wrong);
    expect(peeked.phase).toBe("study");
    expect(peeked.peeks).toBe(1);
    expect(peeked.found).toEqual(["lantern"]);
    expect(peeked.guesses).toEqual(["wagon"]);
    // The peek shows the original scene again.
    expect(ids(whatsMissingScene(peeked))).toEqual(ids(CAMP));
    // Ready resumes the round with the found answers kept.
    const resumed = finding(peeked);
    expect(resumed.phase).toBe("finding");
    expect(resumed.found).toEqual(["lantern"]);
    expect(whatsMissingProgress(resumed)).toEqual({ found: 1, total: 2, complete: false });
    expect(peekWhatsMissing(resumed).peeks).toBe(2);
  });

  it("peek is inert outside finding", () => {
    const s0 = start(removalRound());
    const s1 = readyWhatsMissing(s0);
    const s2 = finishWhatsMissingTransition(s1);
    const revealed = revealWhatsMissing(s2);
    const exited = exitWhatsMissing(s2);
    expect(peekWhatsMissing(s0)).toBe(s0);
    expect(peekWhatsMissing(s1)).toBe(s1);
    expect(peekWhatsMissing(revealed)).toBe(revealed);
    expect(peekWhatsMissing(exited)).toBe(exited);
  });

  it("reveal shows the original scene from finding or transition, and is inert elsewhere", () => {
    const round = removalRound();
    const s0 = start(round);
    const s1 = readyWhatsMissing(s0);
    const s2 = finishWhatsMissingTransition(s1);
    const fromFinding = revealWhatsMissing(s2);
    expect(fromFinding.phase).toBe("revealed");
    expect(ids(whatsMissingScene(fromFinding))).toEqual(ids(round.before));
    expect(revealWhatsMissing(s1).phase).toBe("revealed");
    expect(revealWhatsMissing(s0)).toBe(s0);
    expect(revealWhatsMissing(fromFinding)).toBe(fromFinding);
    const exited = exitWhatsMissing(s2);
    expect(revealWhatsMissing(exited)).toBe(exited);
  });

  it("exit leaves from any phase and is inert once exited", () => {
    const s0 = start(removalRound());
    const s1 = readyWhatsMissing(s0);
    const s2 = finishWhatsMissingTransition(s1);
    const revealed = revealWhatsMissing(s2);
    for (const state of [s0, s1, s2, revealed]) {
      expect(exitWhatsMissing(state).phase).toBe("exited");
    }
    const exited = exitWhatsMissing(s0);
    expect(exitWhatsMissing(exited)).toBe(exited);
  });
});

describe("guessWhatsMissing", () => {
  it("counts guesses only in finding", () => {
    const s0 = start(removalRound());
    const s1 = readyWhatsMissing(s0);
    const s2 = finishWhatsMissingTransition(s1);
    expect(guessWhatsMissing(s0, "banner")).toBe(s0);
    expect(guessWhatsMissing(s1, "banner")).toBe(s1);
    const revealed = revealWhatsMissing(s2);
    expect(guessWhatsMissing(revealed, "banner")).toBe(revealed);
    const exited = exitWhatsMissing(s2);
    expect(guessWhatsMissing(exited, "banner")).toBe(exited);
  });

  it("records a wrong guess once, keeps playing and never penalizes", () => {
    const s = finding(start(removalRound()));
    const g1 = guessWhatsMissing(s, "wagon");
    expect(g1.guesses).toEqual(["wagon"]);
    expect(g1.phase).toBe("finding");
    expect(g1.found).toEqual([]);
    // A repeated tap on the same wrong piece is inert.
    expect(guessWhatsMissing(g1, "wagon")).toBe(g1);
    const g2 = guessWhatsMissing(g1, "blanket");
    expect(g2.guesses).toEqual(["wagon", "blanket"]);
    // The friendly retry still wins the round, wrong guesses kept on record.
    const won = guessWhatsMissing(g2, "banner");
    expect(won.found).toEqual(["banner"]);
    expect(won.guesses).toEqual(["wagon", "blanket"]);
    expect(won.phase).toBe("revealed");
  });

  it("treats repeated taps on a found answer as inert", () => {
    const s = finding(start(swappedRound()));
    const g1 = guessWhatsMissing(s, "lantern");
    expect(g1.found).toEqual(["lantern"]);
    expect(g1.phase).toBe("finding");
    expect(guessWhatsMissing(g1, "lantern")).toBe(g1);
    expect(guessWhatsMissing(g1, "lantern").found).toHaveLength(1);
  });

  it("gives partial credit for multiple changes and auto-reveals when every answer is found", () => {
    const round = swappedRound();
    let state = finding(start(round));
    state = guessWhatsMissing(state, "lantern");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
    expect(state.phase).toBe("finding");
    state = guessWhatsMissing(state, "banner");
    expect(whatsMissingProgress(state)).toEqual({ found: 2, total: 2, complete: true });
    // Finding every answer reveals the original scene without a separate reveal call.
    expect(state.phase).toBe("revealed");
    expect(ids(whatsMissingScene(state))).toEqual(ids(round.before));
  });

  it("auto-reveals a two-removal round only when both missing pieces are found", () => {
    const round = removalRound(["banner", "blanket"]);
    let state = finding(start(round));
    state = guessWhatsMissing(state, "banner");
    expect(state.phase).toBe("finding");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
    state = guessWhatsMissing(state, "blanket");
    expect(state.phase).toBe("revealed");
    expect(ids(whatsMissingScene(state))).toEqual(ids(round.before));
  });
});

describe("projections", () => {
  it("shows the original scene in study and revealed, the changed scene otherwise", () => {
    const round = removalRound();
    const s0 = start(round);
    expect(ids(whatsMissingScene(s0))).toEqual(ids(round.before));
    const s1 = readyWhatsMissing(s0);
    expect(ids(whatsMissingScene(s1))).toEqual(ids(round.after));
    const s2 = finishWhatsMissingTransition(s1);
    expect(ids(whatsMissingScene(s2))).toEqual(ids(round.after));
    expect(ids(whatsMissingScene(revealWhatsMissing(s2)))).toEqual(ids(round.before));
    expect(ids(whatsMissingScene(exitWhatsMissing(s2)))).toEqual(ids(round.after));
  });

  it("offers pictured answers from before for removals, from after for moves and swaps", () => {
    const removal = removalRound();
    const removalChoices = whatsMissingChoices(start(removal));
    expect(ids(removalChoices)).toEqual(ids(removal.before));
    // The missing piece is only pictured in before, and every choice has a picture.
    expect(ids(removalChoices)).toContain("banner");
    expect(ids(removal.after)).not.toContain("banner");
    expect(removalChoices.every((c) => typeof c.art === "string" && c.art.length > 0)).toBe(true);

    const moved = movedRound();
    expect(ids(whatsMissingChoices(start(moved)))).toEqual(ids(moved.after));
    const swapped = swappedRound();
    expect(ids(whatsMissingChoices(start(swapped)))).toEqual(ids(swapped.after));
  });

  it("lets kids tap the changed objects of a move or swap in the finding scene", () => {
    // The finding scene is the changed scene, so the moved and swapped pieces are tappable there.
    const moved = finding(start(movedRound()));
    expect(ids(whatsMissingScene(moved))).toContain("banner");
    expect(guessWhatsMissing(moved, "banner").phase).toBe("revealed");
    const swapped = finding(start(swappedRound()));
    const sceneIds = ids(whatsMissingScene(swapped));
    expect(sceneIds).toContain("lantern");
    expect(sceneIds).toContain("banner");
  });
});

describe("resizing", () => {
  it("a resize only re-renders: projections are repeatable and leave the state untouched", () => {
    const state = finding(start(swappedRound()));
    const snapshot = JSON.stringify(state);
    const scene1 = whatsMissingScene(state);
    const choices1 = whatsMissingChoices(state);
    const progress1 = whatsMissingProgress(state);
    // Asking again, as a re-render at a new viewport size would, returns the same content.
    const scene2 = whatsMissingScene(state);
    expect(scene2).toEqual(scene1);
    expect(scene2).not.toBe(scene1);
    expect(scene2[0]).not.toBe(scene1[0]);
    const choices2 = whatsMissingChoices(state);
    expect(choices2).toEqual(choices1);
    expect(whatsMissingProgress(state)).toEqual(progress1);
    expect(whatsMissingProgress(state)).not.toBe(progress1);
    expect(JSON.stringify(state)).toBe(snapshot);
    // Mutating what a projection handed out changes nothing the next render sees.
    scene1.pop();
    const first = scene1[0];
    if (first) first.name = "Changed";
    choices1.length = 0;
    expect(whatsMissingScene(state)).toEqual(scene2);
    expect(whatsMissingChoices(state)).toEqual(choices2);
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});

describe("exit during the transition", () => {
  it("is final: no later transition, guess, peek or reveal revives the round", () => {
    const s0 = start(movedRound());
    const transitioning = readyWhatsMissing(s0);
    expect(transitioning.phase).toBe("transition");
    const exited = exitWhatsMissing(transitioning);
    expect(exited.phase).toBe("exited");
    expect(finishWhatsMissingTransition(exited)).toBe(exited);
    expect(readyWhatsMissing(exited)).toBe(exited);
    expect(peekWhatsMissing(exited)).toBe(exited);
    expect(guessWhatsMissing(exited, "banner")).toBe(exited);
    expect(revealWhatsMissing(exited)).toBe(exited);
    expect(exitWhatsMissing(exited)).toBe(exited);
    expect(exited.phase).toBe("exited");
    // Projections still answer, from the state the round ended in.
    expect(whatsMissingProgress(exited)).toEqual({ found: 0, total: 1, complete: false });
    expect(ids(whatsMissingScene(exited))).toEqual(ids(movedRound().after));
  });
});

describe("each change type, played end to end on #810 rounds", () => {
  const builds: [string, () => ReturnType<typeof createWhatsMissingRound>][] = [
    ["removal", () => createWhatsMissingRound(CAMP, { random: () => 0 })],
    ["two removals", () => createWhatsMissingRound(CAMP, { difficulty: "harder", random: () => 0 })],
    ["move", () => createWhatsMissingRound(CAMP, { difficulty: "harder", changeKind: "moved", emptySpots: ["s9"], random: () => 0 })],
    ["swap", () => createWhatsMissingRound(CAMP, { difficulty: "harder", changeKind: "swapped", random: () => 0 })],
  ];
  for (const [label, build] of builds) {
    it(`plays a ${label} round to its reveal and leaves the camp untouched`, () => {
      const campSnapshot = JSON.stringify(CAMP);
      const built = build();
      if (!built.ok) throw new Error(`round refused: ${built.reason}`);
      const round = built.round;
      const roundSnapshot = JSON.stringify(round);
      let state = start(round);
      expect(state.phase).toBe("study");
      state = finding(state);
      // Wrong taps first: friendly retries on every change type.
      const bystander = round.before.find((p) => !round.answers.includes(p.id));
      if (bystander) {
        state = guessWhatsMissing(state, bystander.id);
        expect(state.phase).toBe("finding");
      }
      const answers = round.answers;
      for (let i = 0; i < answers.length; i++) {
        state = guessWhatsMissing(state, answers[i]!);
        if (i < answers.length - 1) {
          expect(state.phase, label).toBe("finding");
          expect(whatsMissingProgress(state).complete, label).toBe(false);
        }
      }
      expect(state.phase, label).toBe("revealed");
      expect(whatsMissingProgress(state)).toEqual({ found: answers.length, total: answers.length, complete: true });
      expect(ids(whatsMissingScene(state)), label).toEqual(ids(round.before));
      // The real camp and the round input are byte-for-byte unchanged.
      expect(JSON.stringify(CAMP), label).toBe(campSnapshot);
      expect(JSON.stringify(round), label).toBe(roundSnapshot);
    });
  }

  it("never mutates the round input, even when it is frozen", () => {
    const round = deepFreeze(removalRound(["banner", "blanket"]));
    const snapshot = JSON.stringify(round);
    let state = start(round);
    state = finding(state);
    state = guessWhatsMissing(state, "wagon");
    expect(guessWhatsMissing(state, "wagon")).toBe(state);
    state = guessWhatsMissing(state, "banner");
    state = peekWhatsMissing(state);
    state = finding(state);
    state = guessWhatsMissing(state, "blanket");
    expect(state.phase).toBe("revealed");
    state = revealWhatsMissing(state);
    state = exitWhatsMissing(state);
    expect(state.phase).toBe("exited");
    expect(JSON.stringify(round)).toBe(snapshot);
  });
});
