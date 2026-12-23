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
} from "./whats-missing-play";
import type { Piece, PlayRound } from "./whats-missing-play";

const piece = (id: string, spot: string): Piece => ({ id, name: id, art: `/${id}.png`, spot });

function removalRound(): PlayRound {
  const before = [piece("lantern", "s0"), piece("banner", "s1"), piece("blanket", "s2"), piece("wagon", "s3")];
  const after = before.filter((p) => p.id !== "lantern").map((p) => ({ ...p }));
  return {
    before,
    after,
    changes: [{ kind: "removed", pieceIds: ["lantern"], answerIds: ["lantern"], fromSpot: "s0" }],
    answers: ["lantern"],
  };
}

function moveRound(): PlayRound {
  const before = [piece("lantern", "s0"), piece("banner", "s1"), piece("blanket", "s2"), piece("wagon", "s3")];
  const after = before.map((p) => (p.id === "banner" ? { ...p, spot: "s9" } : { ...p }));
  return {
    before,
    after,
    changes: [{ kind: "moved", pieceIds: ["banner"], answerIds: ["banner"], fromSpot: "s1", toSpot: "s9" }],
    answers: ["banner"],
  };
}

function swapRound(): PlayRound {
  const before = [piece("lantern", "s0"), piece("banner", "s1"), piece("blanket", "s2"), piece("wagon", "s3")];
  const after = before.map((p) =>
    p.id === "lantern" ? { ...p, spot: "s1" } : p.id === "banner" ? { ...p, spot: "s0" } : { ...p },
  );
  return {
    before,
    after,
    changes: [{ kind: "swapped", pieceIds: ["lantern", "banner"], answerIds: ["lantern", "banner"], fromSpot: "s0", toSpot: "s1" }],
    answers: ["lantern", "banner"],
  };
}

function multiRemovalRound(): PlayRound {
  const before = [piece("lantern", "s0"), piece("banner", "s1"), piece("blanket", "s2"), piece("wagon", "s3")];
  const after = before.filter((p) => p.id !== "lantern" && p.id !== "wagon").map((p) => ({ ...p }));
  return {
    before,
    after,
    changes: [
      { kind: "removed", pieceIds: ["lantern"], answerIds: ["lantern"], fromSpot: "s0" },
      { kind: "removed", pieceIds: ["wagon"], answerIds: ["wagon"], fromSpot: "s3" },
    ],
    answers: ["lantern", "wagon"],
  };
}

function start(round: PlayRound, options?: { reducedMotion?: boolean }) {
  const r = startWhatsMissing(round, options);
  if (!r.ok) throw new Error("refused");
  return r.state;
}

describe("whats-missing-play (#811)", () => {
  describe("startWhatsMissing validation", () => {
    it("refuses a round with no changes", () => {
      const round = removalRound();
      expect(startWhatsMissing({ ...round, changes: [] })).toMatchObject({ ok: false, reason: "invalid-round" });
    });
    it("refuses a round with no answers", () => {
      const round = removalRound();
      expect(startWhatsMissing({ ...round, answers: [] })).toMatchObject({ ok: false, reason: "invalid-round" });
    });
    it("refuses duplicate answers", () => {
      const round = removalRound();
      expect(startWhatsMissing({ ...round, answers: ["lantern", "lantern"] })).toMatchObject({ ok: false, reason: "invalid-round" });
    });
    it("refuses an answer absent from before", () => {
      const round = removalRound();
      expect(startWhatsMissing({ ...round, answers: ["ghost"] })).toMatchObject({ ok: false, reason: "invalid-round" });
    });
    it("never mutates the round input", () => {
      const round = removalRound();
      const snapshot = JSON.stringify(round);
      start(round);
      expect(JSON.stringify(round)).toBe(snapshot);
    });
  });

  describe("goal and transition", () => {
    it("sets a removal goal that names no answer piece", () => {
      const state = start(removalRound());
      expect(state.phase).toBe("study");
      expect(state.goal.toLowerCase()).toContain("missing");
      expect(state.goal).not.toContain("lantern");
      expect(state.goal).not.toContain("banner");
      expect(state.goal).not.toContain("blanket");
      expect(state.goal).not.toContain("wagon");
    });
    it("sets a tap-what-changed goal for moves and swaps", () => {
      const move = start(moveRound());
      expect(move.goal.toLowerCase()).toContain("tap");
      expect(move.goal).not.toContain("banner");
      const swap = start(swapRound());
      expect(swap.goal.toLowerCase()).toContain("tap");
      expect(swap.goal).not.toContain("lantern");
    });
    it("uses the cloud transition by default and simple under reduced motion", () => {
      expect(start(removalRound()).transition).toBe("cloud");
      expect(start(removalRound()).reducedMotion).toBe(false);
      const reduced = start(removalRound(), { reducedMotion: true });
      expect(reduced.transition).toBe("simple");
      expect(reduced.reducedMotion).toBe(true);
    });
  });

  describe("phase flow", () => {
    it("study -> transition -> finding via ready and finish", () => {
      let state = start(removalRound());
      expect(state.phase).toBe("study");
      state = readyWhatsMissing(state);
      expect(state.phase).toBe("transition");
      state = finishWhatsMissingTransition(state);
      expect(state.phase).toBe("finding");
    });
    it("ready is inert outside study", () => {
      let state = start(removalRound());
      state = readyWhatsMissing(state);
      const again = readyWhatsMissing(state);
      expect(again.phase).toBe("transition");
      state = finishWhatsMissingTransition(state);
      expect(readyWhatsMissing(state).phase).toBe("finding");
    });
    it("finish is inert outside transition", () => {
      const state = start(removalRound());
      expect(finishWhatsMissingTransition(state).phase).toBe("study");
    });
  });

  describe("guesses", () => {
    it("counts guesses only in finding", () => {
      let state = start(removalRound());
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toHaveLength(0);
      expect(state.guesses).toHaveLength(0);
      state = readyWhatsMissing(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toHaveLength(0);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
    });
    it("records a wrong guess once and lets play continue (friendly retry)", () => {
      let state = start(removalRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "banner");
      expect(state.guesses).toEqual(["banner"]);
      expect(state.phase).toBe("finding");
      // repeated wrong tap is inert
      state = guessWhatsMissing(state, "banner");
      expect(state.guesses).toEqual(["banner"]);
      // still finding, can try again
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
    });
    it("treats repeated taps on a found answer as inert", () => {
      let state = start(swapRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
      expect(state.guesses).toHaveLength(0);
    });
    it("auto-reveals the original scene when every answer is found", () => {
      let state = start(swapRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.phase).toBe("finding");
      state = guessWhatsMissing(state, "banner");
      expect(state.phase).toBe("revealed");
    });
  });

  describe("partial credit", () => {
    it("reports progress for multiple changes", () => {
      let state = start(multiRemovalRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      expect(whatsMissingProgress(state)).toEqual({ found: 0, total: 2, complete: false });
      state = guessWhatsMissing(state, "lantern");
      expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
      expect(state.phase).toBe("finding");
      state = guessWhatsMissing(state, "wagon");
      expect(whatsMissingProgress(state)).toEqual({ found: 2, total: 2, complete: true });
      expect(state.phase).toBe("revealed");
    });
  });

  describe("peek", () => {
    it("returns to study, increments peeks, and keeps found answers", () => {
      let state = start(swapRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
      state = peekWhatsMissing(state);
      expect(state.phase).toBe("study");
      expect(state.peeks).toBe(1);
      expect(state.found).toEqual(["lantern"]);
    });
    it("allows another peek and Ready resumes", () => {
      let state = start(swapRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = peekWhatsMissing(state);
      expect(state.peeks).toBe(1);
      // Ready resumes from study after a peek
      state = readyWhatsMissing(state);
      expect(state.phase).toBe("transition");
      state = finishWhatsMissingTransition(state);
      expect(state.phase).toBe("finding");
      // found answers are still kept
      state = guessWhatsMissing(state, "lantern");
      expect(state.found).toEqual(["lantern"]);
      state = peekWhatsMissing(state);
      expect(state.peeks).toBe(2);
      expect(state.found).toEqual(["lantern"]);
    });
    it("peek is inert outside finding", () => {
      const state = start(removalRound());
      expect(peekWhatsMissing(state).phase).toBe("study");
      expect(peekWhatsMissing(state).peeks).toBe(0);
    });
  });

  describe("reveal", () => {
    it("reveals from finding and from transition", () => {
      let state = start(removalRound());
      state = readyWhatsMissing(state);
      expect(revealWhatsMissing(state).phase).toBe("revealed");
      state = finishWhatsMissingTransition(state);
      expect(revealWhatsMissing(state).phase).toBe("revealed");
    });
    it("reveal is inert from study", () => {
      const state = start(removalRound());
      expect(revealWhatsMissing(state).phase).toBe("study");
    });
  });

  describe("exit", () => {
    it("exits from any phase and is final", () => {
      let state = start(removalRound());
      state = exitWhatsMissing(state);
      expect(state.phase).toBe("exited");
      // nothing revives it
      expect(readyWhatsMissing(state).phase).toBe("exited");
      expect(finishWhatsMissingTransition(state).phase).toBe("exited");
      expect(peekWhatsMissing(state).phase).toBe("exited");
      expect(guessWhatsMissing(state, "lantern").phase).toBe("exited");
      expect(revealWhatsMissing(state).phase).toBe("exited");
      expect(exitWhatsMissing(state).phase).toBe("exited");
    });
    it("exit during the transition is final", () => {
      let state = start(removalRound());
      state = readyWhatsMissing(state);
      expect(state.phase).toBe("transition");
      state = exitWhatsMissing(state);
      expect(state.phase).toBe("exited");
      // the pending transition cannot revive it
      expect(finishWhatsMissingTransition(state).phase).toBe("exited");
      expect(guessWhatsMissing(state, "lantern").phase).toBe("exited");
      expect(guessWhatsMissing(state, "lantern").found).toHaveLength(0);
      expect(peekWhatsMissing(state).phase).toBe("exited");
    });
  });

  describe("scene and choices", () => {
    it("shows before in study/revealed and after otherwise", () => {
      let state = start(removalRound());
      expect(whatsMissingScene(state).map((p) => p.id)).toEqual(["lantern", "banner", "blanket", "wagon"]);
      state = readyWhatsMissing(state);
      expect(whatsMissingScene(state).map((p) => p.id)).toEqual(["banner", "blanket", "wagon"]);
      state = finishWhatsMissingTransition(state);
      expect(whatsMissingScene(state).map((p) => p.id)).toEqual(["banner", "blanket", "wagon"]);
      state = revealWhatsMissing(state);
      expect(whatsMissingScene(state).map((p) => p.id)).toEqual(["lantern", "banner", "blanket", "wagon"]);
    });
    it("offers pictured answers from before for removals", () => {
      const state = start(removalRound());
      const choices = whatsMissingChoices(state);
      expect(choices.map((p) => p.id)).toContain("lantern");
      expect(choices.every((p) => p.art !== null)).toBe(true);
    });
    it("offers the after pieces for moves and swaps (tap changed objects)", () => {
      const move = start(moveRound());
      expect(whatsMissingChoices(move).map((p) => p.id)).toEqual(["lantern", "banner", "blanket", "wagon"]);
      const swap = start(swapRound());
      expect(whatsMissingChoices(swap).map((p) => p.id)).toEqual(["lantern", "banner", "blanket", "wagon"]);
    });
    it("handles resizing: before and after have different lengths", () => {
      let state = start(multiRemovalRound());
      expect(whatsMissingScene(state)).toHaveLength(4);
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      expect(whatsMissingScene(state)).toHaveLength(2);
      state = revealWhatsMissing(state);
      expect(whatsMissingScene(state)).toHaveLength(4);
    });
  });

  describe("each change type plays through", () => {
    it("removed: find the missing piece from pictured answers", () => {
      let state = start(removalRound());
      expect(state.goal.toLowerCase()).toContain("missing");
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(state.phase).toBe("revealed");
      expect(whatsMissingProgress(state).complete).toBe(true);
    });
    it("moved: tap the changed object", () => {
      let state = start(moveRound());
      expect(state.goal.toLowerCase()).toContain("tap");
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      // wrong tap first: friendly retry
      state = guessWhatsMissing(state, "wagon");
      expect(state.guesses).toEqual(["wagon"]);
      expect(state.phase).toBe("finding");
      state = guessWhatsMissing(state, "banner");
      expect(state.phase).toBe("revealed");
    });
    it("swapped: tap both changed objects for full credit", () => {
      let state = start(swapRound());
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      expect(whatsMissingProgress(state)).toEqual({ found: 1, total: 2, complete: false });
      state = guessWhatsMissing(state, "banner");
      expect(whatsMissingProgress(state)).toEqual({ found: 2, total: 2, complete: true });
      expect(state.phase).toBe("revealed");
    });
  });

  describe("reduced motion", () => {
    it("plays the same with a simple transition", () => {
      let state = start(removalRound(), { reducedMotion: true });
      expect(state.transition).toBe("simple");
      state = readyWhatsMissing(state);
      expect(state.phase).toBe("transition");
      state = finishWhatsMissingTransition(state);
      expect(state.phase).toBe("finding");
      state = guessWhatsMissing(state, "lantern");
      expect(state.phase).toBe("revealed");
    });
  });

  describe("the real camp is unchanged", () => {
    it("never mutates the round pieces across a full play-through", () => {
      const round = swapRound();
      const snapshot = JSON.stringify(round);
      let state = start(round);
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "lantern");
      state = peekWhatsMissing(state);
      state = readyWhatsMissing(state);
      state = finishWhatsMissingTransition(state);
      state = guessWhatsMissing(state, "banner");
      state = revealWhatsMissing(state);
      expect(JSON.stringify(round)).toBe(snapshot);
      // the scene/choices projections are copies, not live references
      const scene = whatsMissingScene(state);
      scene.push(piece("injected", "sX"));
      expect(JSON.stringify(round)).toBe(snapshot);
    });
  });
});
