import { describe, expect, it } from "vitest";
import {
  exitWhatsMissing,
  finishWhatsMissingTransition,
  guessWhatsMissing,
  peekWhatsMissing,
  readyWhatsMissing,
  revealWhatsMissing,
  startWhatsMissing,
  whatsMissingChoices,
  whatsMissingProgress,
  whatsMissingScene,
  type Piece,
  type WhatsMissingPlayRound,
  type WhatsMissingState,
} from "./whats-missing-play";

/** Four camp pieces with distinct names, art and spots. */
const pieces = (["lantern", "banner", "blanket", "wagon"] as const).map((id, i) => ({
  id,
  name: id,
  art: `/assets/${id}.webp`,
  spot: `s${i}`,
}));

function piece(id: string): Piece {
  const found = pieces.find((p) => p.id === id);
  if (!found) throw new Error(`no such piece: ${id}`);
  return { ...found };
}

/** A removal round: `lantern` is gone from the after scene. */
function removalRound(): WhatsMissingPlayRound {
  return {
    before: pieces.map((p) => ({ ...p })),
    after: pieces.filter((p) => p.id !== "lantern").map((p) => ({ ...p })),
    changes: [{ kind: "removed", pieceIds: ["lantern"], answerIds: ["lantern"] }],
    answers: ["lantern"],
  };
}

/** A moved round: `banner` moved from s1 to a new spot. */
function movedRound(): WhatsMissingPlayRound {
  return {
    before: pieces.map((p) => ({ ...p })),
    after: pieces.map((p) => (p.id === "banner" ? { ...p, spot: "s9" } : { ...p })),
    changes: [{ kind: "moved", pieceIds: ["banner"], answerIds: ["banner"] }],
    answers: ["banner"],
  };
}

/** A swapped round: `blanket` and `wagon` traded spots. */
function swappedRound(): WhatsMissingPlayRound {
  return {
    before: pieces.map((p) => ({ ...p })),
    after: pieces.map((p) =>
      p.id === "blanket" ? { ...p, spot: "s3" } : p.id === "wagon" ? { ...p, spot: "s2" } : { ...p },
    ),
    changes: [{ kind: "swapped", pieceIds: ["blanket", "wagon"], answerIds: ["blanket", "wagon"] }],
    answers: ["blanket", "wagon"],
  };
}

/** A mixed round: one removal and one move, for partial credit. */
function mixedRound(): WhatsMissingPlayRound {
  return {
    before: pieces.map((p) => ({ ...p })),
    after: pieces
      .filter((p) => p.id !== "lantern")
      .map((p) => (p.id === "banner" ? { ...p, spot: "s9" } : { ...p })),
    changes: [
      { kind: "removed", pieceIds: ["lantern"], answerIds: ["lantern"] },
      { kind: "moved", pieceIds: ["banner"], answerIds: ["banner"] },
    ],
    answers: ["lantern", "banner"],
  };
}

/** Start a round and drive it to the finding phase. */
function toFinding(round: WhatsMissingPlayRound, options?: { reducedMotion?: boolean }): WhatsMissingState {
  const started = startWhatsMissing(round, options);
  if (!started.ok) throw new Error("round refused");
  const finding = finishWhatsMissingTransition(readyWhatsMissing(started.state));
  if (finding.phase !== "finding") throw new Error("did not reach finding");
  return finding;
}

describe("startWhatsMissing validation", () => {
  it("refuses a round with no changes", () => {
    const round = { ...removalRound(), changes: [] };
    expect(startWhatsMissing(round)).toMatchObject({ ok: false, reason: "invalid-round" });
  });

  it("refuses a round with no answers", () => {
    const round = { ...removalRound(), answers: [] };
    expect(startWhatsMissing(round)).toMatchObject({ ok: false, reason: "invalid-round" });
  });

  it("refuses duplicate answers", () => {
    const round = { ...removalRound(), answers: ["lantern", "lantern"] };
    expect(startWhatsMissing(round)).toMatchObject({ ok: false, reason: "invalid-round" });
  });

  it("refuses an answer absent from before", () => {
    const round = { ...removalRound(), answers: ["dragon"] };
    expect(startWhatsMissing(round)).toMatchObject({ ok: false, reason: "invalid-round" });
  });

  it("starts in study with the goal set and no guesses or peeks", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(started.state.phase).toBe("study");
    expect(started.state.goal.length).toBeGreaterThan(0);
    expect(started.state.found).toEqual([]);
    expect(started.state.guesses).toEqual([]);
    expect(started.state.peeks).toBe(0);
  });

  it("never mutates the round it is given", () => {
    const round = mixedRound();
    const snapshot = JSON.stringify(round);
    startWhatsMissing(round);
    expect(JSON.stringify(round)).toBe(snapshot);
  });
});

describe("the goal, set before study", () => {
  it("says what is missing on a removal round", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(started.state.goal).toContain("missing");
  });

  it("says to tap what changed on move and swap rounds", () => {
    for (const round of [movedRound(), swappedRound()]) {
      const started = startWhatsMissing(round);
      if (!started.ok) throw new Error("refused");
      expect(started.state.goal).toContain("tap what changed");
    }
  });

  it("names no answer piece", () => {
    for (const round of [removalRound(), movedRound(), swappedRound(), mixedRound()]) {
      const started = startWhatsMissing(round);
      if (!started.ok) throw new Error("refused");
      const goal = started.state.goal.toLowerCase();
      for (const answerId of round.answers) {
        const answer = piece(answerId);
        expect(goal).not.toContain(answerId.toLowerCase());
        expect(goal).not.toContain(answer.name.toLowerCase());
      }
    }
  });
});

describe("reduced motion", () => {
  it("uses the cloud transition by default", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(started.state.transition).toBe("cloud");
    expect(started.state.reducedMotion).toBe(false);
  });

  it("replaces the cloud with a simple transition under reduced motion", () => {
    const started = startWhatsMissing(removalRound(), { reducedMotion: true });
    if (!started.ok) throw new Error("refused");
    expect(started.state.transition).toBe("simple");
    expect(started.state.reducedMotion).toBe(true);
  });
});

describe("phase transitions", () => {
  it("ready moves study to transition, and finish moves transition to finding", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const transitioning = readyWhatsMissing(started.state);
    expect(transitioning.phase).toBe("transition");
    const finding = finishWhatsMissingTransition(transitioning);
    expect(finding.phase).toBe("finding");
  });

  it("ready is inert outside study", () => {
    const finding = toFinding(removalRound());
    expect(readyWhatsMissing(finding)).toBe(finding);
  });

  it("finish is inert outside transition", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(finishWhatsMissingTransition(started.state)).toBe(started.state);
  });
});

describe("each change type plays through", () => {
  it("removed: find the missing piece and the original scene is revealed", () => {
    let state = toFinding(removalRound());
    expect(whatsMissingScene(state).map((p) => p.id)).not.toContain("lantern");
    state = guessWhatsMissing(state, "lantern");
    expect(state.phase).toBe("revealed");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 1, complete: true });
    // The original scene is shown at the end.
    expect(whatsMissingScene(state).map((p) => p.id)).toContain("lantern");
  });

  it("moved: tap the changed object", () => {
    let state = toFinding(movedRound());
    state = guessWhatsMissing(state, "banner");
    expect(state.phase).toBe("revealed");
    expect(state.found).toEqual(["banner"]);
  });

  it("swapped: both swapped pieces are answers, with partial credit between", () => {
    let state = toFinding(swappedRound());
    state = guessWhatsMissing(state, "blanket");
    expect(state.phase).toBe("finding");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
    state = guessWhatsMissing(state, "wagon");
    expect(state.phase).toBe("revealed");
    expect(whatsMissingProgress(state)).toEqual({ found: 2, total: 2, complete: true });
  });

  it("mixed: partial credit across a removal and a move", () => {
    let state = toFinding(mixedRound());
    state = guessWhatsMissing(state, "lantern");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
    expect(state.phase).toBe("finding");
    state = guessWhatsMissing(state, "banner");
    expect(state.phase).toBe("revealed");
  });
});

describe("guesses: friendly retries, repeated taps inert", () => {
  it("a wrong guess is recorded once and play continues", () => {
    let state = toFinding(removalRound());
    state = guessWhatsMissing(state, "wagon");
    expect(state.guesses).toEqual(["wagon"]);
    expect(state.phase).toBe("finding");
    expect(state.found).toEqual([]);
  });

  it("repeated taps on the same wrong piece are inert", () => {
    let state = toFinding(removalRound());
    state = guessWhatsMissing(state, "wagon");
    state = guessWhatsMissing(state, "wagon");
    state = guessWhatsMissing(state, "wagon");
    expect(state.guesses).toEqual(["wagon"]);
  });

  it("repeated taps on a found piece are inert", () => {
    let state = toFinding(swappedRound());
    state = guessWhatsMissing(state, "blanket");
    const after = guessWhatsMissing(state, "blanket");
    expect(after.found).toEqual(["blanket"]);
    expect(after).toBe(state);
  });

  it("guesses count only in finding", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    // Study: inert.
    expect(guessWhatsMissing(started.state, "lantern")).toBe(started.state);
    // Transition: inert.
    const transitioning = readyWhatsMissing(started.state);
    expect(guessWhatsMissing(transitioning, "lantern")).toBe(transitioning);
    // Revealed: inert.
    const revealed = revealWhatsMissing(finishWhatsMissingTransition(transitioning));
    expect(guessWhatsMissing(revealed, "lantern")).toBe(revealed);
  });

  it("a wrong guess costs nothing: the right answer still wins afterwards", () => {
    let state = toFinding(removalRound());
    state = guessWhatsMissing(state, "wagon");
    state = guessWhatsMissing(state, "banner");
    state = guessWhatsMissing(state, "lantern");
    expect(state.phase).toBe("revealed");
    expect(state.guesses).toEqual(["wagon", "banner"]);
  });
});

describe("peek: another look at the original scene", () => {
  it("returns to study, counts the peek, and keeps found answers", () => {
    let state = toFinding(swappedRound());
    state = guessWhatsMissing(state, "blanket");
    const peeked = peekWhatsMissing(state);
    expect(peeked.phase).toBe("study");
    expect(peeked.peeks).toBe(1);
    expect(peeked.found).toEqual(["blanket"]);
    // The original scene is shown while studying again.
    expect(whatsMissingScene(peeked).map((p) => p.id)).toEqual(["lantern", "banner", "blanket", "wagon"]);
  });

  it("ready resumes the round after a peek", () => {
    let state = toFinding(removalRound());
    state = peekWhatsMissing(state);
    state = readyWhatsMissing(state);
    expect(state.phase).toBe("transition");
    state = finishWhatsMissingTransition(state);
    expect(state.phase).toBe("finding");
    // Found answers survived the peek and the resume.
    state = guessWhatsMissing(state, "lantern");
    expect(state.phase).toBe("revealed");
  });

  it("peek is inert outside finding", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(peekWhatsMissing(started.state)).toBe(started.state);
  });

  it("another peek counts again", () => {
    let state = toFinding(removalRound());
    state = peekWhatsMissing(state);
    state = finishWhatsMissingTransition(readyWhatsMissing(state));
    state = peekWhatsMissing(state);
    expect(state.peeks).toBe(2);
  });
});

describe("reveal: the original scene at the end", () => {
  it("reveals from finding", () => {
    const finding = toFinding(removalRound());
    const revealed = revealWhatsMissing(finding);
    expect(revealed.phase).toBe("revealed");
    expect(whatsMissingScene(revealed).map((p) => p.id)).toContain("lantern");
  });

  it("reveals from transition", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const revealed = revealWhatsMissing(readyWhatsMissing(started.state));
    expect(revealed.phase).toBe("revealed");
  });

  it("is inert from study and exited", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(revealWhatsMissing(started.state)).toBe(started.state);
    expect(revealWhatsMissing(exitWhatsMissing(started.state))).toMatchObject({ phase: "exited" });
  });
});

describe("exit during the transition is final", () => {
  it("exits from any phase", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    expect(exitWhatsMissing(started.state).phase).toBe("exited");
    expect(exitWhatsMissing(readyWhatsMissing(started.state)).phase).toBe("exited");
    expect(exitWhatsMissing(toFinding(removalRound())).phase).toBe("exited");
  });

  it("no later transition, guess, peek, ready or reveal revives it", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const exited = exitWhatsMissing(readyWhatsMissing(started.state));
    expect(exited.phase).toBe("exited");
    // The cloud finishes: still exited.
    expect(finishWhatsMissingTransition(exited).phase).toBe("exited");
    // A guess: still exited, nothing recorded.
    const guessed = guessWhatsMissing(exited, "lantern");
    expect(guessed.phase).toBe("exited");
    expect(guessed.found).toEqual([]);
    expect(guessed.guesses).toEqual([]);
    // A peek: still exited.
    expect(peekWhatsMissing(exited).phase).toBe("exited");
    // Ready: still exited.
    expect(readyWhatsMissing(exited).phase).toBe("exited");
    // Reveal: still exited.
    expect(revealWhatsMissing(exited).phase).toBe("exited");
  });

  it("exit is idempotent", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const exited = exitWhatsMissing(started.state);
    expect(exitWhatsMissing(exited)).toBe(exited);
  });
});

describe("scene and choices", () => {
  it("scene shows before in study and revealed, after else", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const beforeIds = started.state.before.map((p) => p.id);
    const afterIds = started.state.after.map((p) => p.id);
    expect(whatsMissingScene(started.state).map((p) => p.id)).toEqual(beforeIds);
    const transitioning = readyWhatsMissing(started.state);
    expect(whatsMissingScene(transitioning).map((p) => p.id)).toEqual(afterIds);
    const finding = finishWhatsMissingTransition(transitioning);
    expect(whatsMissingScene(finding).map((p) => p.id)).toEqual(afterIds);
    const revealed = revealWhatsMissing(finding);
    expect(whatsMissingScene(revealed).map((p) => p.id)).toEqual(beforeIds);
    expect(whatsMissingScene(exitWhatsMissing(finding)).map((p) => p.id)).toEqual(afterIds);
  });

  it("choices picture the before pieces when anything was removed", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    // The removed lantern can only be pictured from before.
    expect(whatsMissingChoices(started.state).map((p) => p.id)).toContain("lantern");
    expect(whatsMissingChoices(started.state).map((p) => p.id)).toEqual(
      started.state.before.map((p) => p.id),
    );
  });

  it("choices picture the after pieces for moves and swaps", () => {
    for (const round of [movedRound(), swappedRound()]) {
      const started = startWhatsMissing(round);
      if (!started.ok) throw new Error("refused");
      expect(whatsMissingChoices(started.state).map((p) => p.id)).toEqual(
        started.state.after.map((p) => p.id),
      );
    }
  });
});

describe("resizing: the core is pure and size-agnostic", () => {
  it("selectors return the same results on repeated calls", () => {
    const state = toFinding(mixedRound());
    const sceneFirst = whatsMissingScene(state);
    const choicesFirst = whatsMissingChoices(state);
    const progressFirst = whatsMissingProgress(state);
    // Re-render at any size re-reads the same state: same answers every time.
    expect(whatsMissingScene(state)).toEqual(sceneFirst);
    expect(whatsMissingChoices(state)).toEqual(choicesFirst);
    expect(whatsMissingProgress(state)).toEqual(progressFirst);
  });

  it("carries full piece data (id, name, art, spot) through to the selectors", () => {
    const state = toFinding(removalRound());
    for (const p of whatsMissingChoices(state)) {
      expect(p.id).toBeTruthy();
      expect(p.name).toBeTruthy();
      expect(p.art).toBeTruthy();
      expect(p.spot).toBeTruthy();
    }
  });

  it("plays rounds of different sizes", () => {
    // One piece, one change.
    const tiny: WhatsMissingPlayRound = {
      before: [piece("lantern")],
      after: [],
      changes: [{ kind: "removed", pieceIds: ["lantern"], answerIds: ["lantern"] }],
      answers: ["lantern"],
    };
    const tinyStarted = startWhatsMissing(tiny);
    if (!tinyStarted.ok) throw new Error("refused");
    expect(whatsMissingProgress(tinyStarted.state).total).toBe(1);

    // Many pieces, many changes.
    const many: Piece[] = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      name: `Piece ${i}`,
      art: `/assets/p${i}.webp`,
      spot: `spot${i}`,
    }));
    const big: WhatsMissingPlayRound = {
      before: many,
      after: many.filter((p) => p.id !== "p0" && p.id !== "p1"),
      changes: [
        { kind: "removed", pieceIds: ["p0"], answerIds: ["p0"] },
        { kind: "removed", pieceIds: ["p1"], answerIds: ["p1"] },
      ],
      answers: ["p0", "p1"],
    };
    let state = toFinding(big);
    expect(whatsMissingProgress(state)).toEqual({ found: 0, total: 2, complete: false });
    state = guessWhatsMissing(state, "p0");
    expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
    state = guessWhatsMissing(state, "p1");
    expect(state.phase).toBe("revealed");
  });

  it("selectors do not mutate the state they read", () => {
    const state = toFinding(mixedRound());
    const snapshot = JSON.stringify(state);
    whatsMissingScene(state);
    whatsMissingChoices(state);
    whatsMissingProgress(state);
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});

describe("the real camp is unchanged", () => {
  it("a full playthrough never mutates the round input", () => {
    const round = mixedRound();
    const snapshot = JSON.stringify(round);
    let state = toFinding(round);
    state = guessWhatsMissing(state, "wagon");
    state = peekWhatsMissing(state);
    state = finishWhatsMissingTransition(readyWhatsMissing(state));
    state = guessWhatsMissing(state, "lantern");
    state = guessWhatsMissing(state, "banner");
    revealWhatsMissing(state);
    exitWhatsMissing(state);
    expect(JSON.stringify(round)).toBe(snapshot);
  });

  it("state transitions never mutate the previous state", () => {
    const started = startWhatsMissing(removalRound());
    if (!started.ok) throw new Error("refused");
    const snapshot = JSON.stringify(started.state);
    const next = readyWhatsMissing(started.state);
    guessWhatsMissing(next, "lantern");
    peekWhatsMissing(next);
    exitWhatsMissing(next);
    revealWhatsMissing(next);
    expect(JSON.stringify(started.state)).toBe(snapshot);
  });

  it("the state holds copies, not the round's own arrays", () => {
    const round = removalRound();
    const started = startWhatsMissing(round);
    if (!started.ok) throw new Error("refused");
    expect(started.state.before).not.toBe(round.before);
    expect(started.state.after).not.toBe(round.after);
    expect(started.state.answers).not.toBe(round.answers);
    expect(started.state.changes).not.toBe(round.changes);
    expect(started.state.before[0]).not.toBe(round.before[0]);
  });
});
