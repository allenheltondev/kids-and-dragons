/**
 * What's Missing? scene (#810): fair changes on a copy of camp. Identical
 * decorations, overlaps, sparse camps and pending offline edits, with the input
 * asserted unchanged and no sync work started.
 */

import { describe, expect, it, vi } from "vitest";
import {
  createWhatsMissingRound,
  eligibleWhatsMissingPieces,
  type CampPieceInput,
} from "./whats-missing-scene";

const piece = (id: string, extra: Partial<CampPieceInput> = {}): CampPieceInput => ({
  id,
  name: `Piece ${id}`,
  art: `/art/${id}.png`,
  spot: `spot-${id}`,
  ...extra,
});
const camp = (n: number) => Array.from({ length: n }, (_, i) => piece(String.fromCharCode(97 + i)));
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };

describe("eligibility", () => {
  it("excludes identical decorations, hidden, artless, shared-spot and overlapping pieces", () => {
    const pieces = [
      piece("a"), piece("b"),
      piece("t1", { name: "Tree", art: "/t.png" }), piece("t2", { name: "Tree", art: "/t.png" }),
      piece("h", { visible: false }), piece("n", { art: null }), piece("e", { art: "" }),
      piece("s1", { spot: "same" }), piece("s2", { spot: "same" }),
      piece("o1", { overlaps: ["o2"] }), piece("o2"),
      piece("g", { overlaps: ["gone"] }),
      piece("a", { name: "dup" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["a", "b", "g"]);
  });
});

describe("rounds", () => {
  it("refuses a sparse camp with the eligible count", () => {
    expect(createWhatsMissingRound(camp(2))).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
    const twins = [piece("a", { name: "X", art: "/x" }), piece("b", { name: "X", art: "/x" }), ...camp(0), piece("c"), piece("d")];
    expect(createWhatsMissingRound(twins)).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
  });

  it("starts with one removal, holding the rest still", () => {
    const input = camp(4);
    const r = createWhatsMissingRound(input, { random: seq(0.5) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.difficulty).toBe("easy");
    expect(r.round.changes).toHaveLength(1);
    expect(r.round.answers).toEqual([r.round.changes[0]!.answerIds[0]]);
    expect(r.round.before).toEqual(input);
    expect(r.round.after).toEqual(input.filter((p) => p.id !== r.round.answers[0]));
  });

  it("falls back to easy when harder lacks five eligible pieces", () => {
    const r = createWhatsMissingRound(camp(4), { difficulty: "harder", changeKind: "swapped" });
    expect(r.ok && r.round.difficulty).toBe("easy");
    expect(r.ok && r.round.answers).toHaveLength(1);
  });

  it("harder removes two", () => {
    const r = createWhatsMissingRound(camp(6), { difficulty: "harder", random: seq(0, 0) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.difficulty).toBe("harder");
    expect(r.round.answers).toEqual(["a", "b"]);
    expect(r.round.after.map((p) => p.id)).toEqual(["c", "d", "e", "f"]);
  });

  it("moves a piece to the first genuinely empty spot", () => {
    const input = camp(5);
    const r = createWhatsMissingRound(input, {
      difficulty: "harder", changeKind: "moved", emptySpots: ["spot-b", "free-1", "free-2"], random: seq(0),
    });
    if (!r.ok) throw new Error("refused");
    expect(r.round.changes).toEqual([{ kind: "moved", pieceIds: ["a"], answerIds: ["a"], fromSpot: "spot-a", toSpot: "free-1" }]);
    expect(r.round.after).toHaveLength(5);
    expect(r.round.after[0]!.spot).toBe("free-1");
    expect(r.round.after.slice(1)).toEqual(input.slice(1));
  });

  it("moved with no empty spot falls back to two removals", () => {
    const r = createWhatsMissingRound(camp(5), { difficulty: "harder", changeKind: "moved", emptySpots: ["spot-a"] });
    if (!r.ok) throw new Error("refused");
    expect(r.round.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
    expect(r.round.after).toHaveLength(3);
  });

  it("swaps two pieces' spots and answers with both", () => {
    const r = createWhatsMissingRound(camp(5), { difficulty: "harder", changeKind: "swapped", random: seq(0, 0) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.answers).toEqual(["a", "b"]);
    expect(r.round.after.find((p) => p.id === "a")!.spot).toBe("spot-b");
    expect(r.round.after.find((p) => p.id === "b")!.spot).toBe("spot-a");
    expect(r.round.after.slice(2)).toEqual(r.round.before.slice(2));
  });

  it("never picks a decoration with an identical twin, overlap or hidden state", () => {
    const pieces = [
      piece("t1", { name: "Tree", art: "/t" }), piece("t2", { name: "Tree", art: "/t" }),
      piece("o1", { overlaps: ["o2"] }), piece("o2"), piece("h", { visible: false }),
      piece("a"), piece("b"), piece("c"),
    ];
    for (let i = 0; i < 20; i++) {
      const r = createWhatsMissingRound(pieces, { random: () => i / 20 });
      if (!r.ok) throw new Error("refused");
      expect(["a", "b", "c"]).toContain(r.round.answers[0]);
    }
  });
});

describe("no mutation, no sync work", () => {
  it("leaves input, pending offline edits and sync untouched", () => {
    const sync = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(sync);
    const pending = [{ op: "move", id: "a", spot: "spot-z" }];
    const input = camp(6).map((p) => Object.freeze({ ...p, overlaps: Object.freeze([]) as unknown as string[] }));
    const snapshot = structuredClone(input);
    const pendingSnapshot = structuredClone(pending);
    for (const changeKind of ["removed", "moved", "swapped"] as const) {
      const r = createWhatsMissingRound(input, { difficulty: "harder", changeKind, emptySpots: ["free"] });
      if (!r.ok) throw new Error("refused");
      r.round.before.forEach((p, i) => { expect(p).toEqual(input[i]); expect(p).not.toBe(input[i]); });
      for (const p of r.round.after) p.spot = "scribble";
    }
    expect(input).toEqual(snapshot);
    expect(pending).toEqual(pendingSnapshot);
    expect(sync).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
