import { describe, expect, it } from "vitest";
import { createWhatsMissingRound, eligibleWhatsMissingPieces, type CampPieceInput } from "./whats-missing-scene";

const mk = (n: number): CampPieceInput[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Piece ${i}`, art: `/a/${i}.png`, spot: `s${i}` }));
const seq = (...v: number[]) => { let i = 0; return (): number => v[i++ % v.length]!; };

describe("eligibleWhatsMissingPieces", () => {
  it("excludes identical decorations, overlaps, hidden, artless and shared spots", () => {
    const pieces: CampPieceInput[] = [
      ...mk(3),
      { id: "d1", name: "Flag", art: "/f", spot: "x1" },
      { id: "d2", name: "Flag", art: "/f", spot: "x2" },
      { id: "o1", name: "O1", art: "/o1", spot: "y1", overlaps: ["o2"] },
      { id: "o2", name: "O2", art: "/o2", spot: "y2" },
      { id: "h", name: "H", art: "/h", spot: "z1", visible: false },
      { id: "n", name: "N", art: "", spot: "z2" },
      { id: "c1", name: "C1", art: "/c1", spot: "same" },
      { id: "c2", name: "C2", art: "/c2", spot: "same" },
      { id: "ghost", name: "G", art: "/g", spot: "g", overlaps: ["missing"] },
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["p0", "p1", "p2", "ghost"]);
  });
  it("collapses duplicate ids, first wins", () => {
    const p = [...mk(3), { id: "p0", name: "Other", art: "/x", spot: "s0" }];
    expect(eligibleWhatsMissingPieces(p)[0]!.name).toBe("Piece 0");
  });
});

describe("createWhatsMissingRound", () => {
  it("refuses sparse camps with the eligible count", () => {
    expect(createWhatsMissingRound(mk(2))).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
  });
  it("removes exactly one piece by default, holding the rest still", () => {
    const input = mk(4);
    const snapshot = structuredClone(input);
    const r = createWhatsMissingRound(input, { random: seq(0.5) });
    if (!r.ok) throw new Error("refused");
    expect(input).toEqual(snapshot);
    expect(r.round.before).toEqual(snapshot);
    expect(r.round.before[0]).not.toBe(input[0]);
    expect(r.round.answers).toEqual(["p2"]);
    expect(r.round.after).toEqual(snapshot.filter((p) => p.id !== "p2"));
    expect(r.round.difficulty).toBe("easy");
  });
  it("falls back to easy when harder lacks 5 eligible", () => {
    const r = createWhatsMissingRound(mk(4), { difficulty: "harder" });
    if (!r.ok) throw new Error("refused");
    expect(r.round.difficulty).toBe("easy");
    expect(r.round.answers).toHaveLength(1);
  });
  it("harder removes two", () => {
    const r = createWhatsMissingRound(mk(6), { difficulty: "harder", random: seq(0, 0) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.difficulty).toBe("harder");
    expect(r.round.answers).toEqual(["p0", "p1"]);
    expect(r.round.after).toHaveLength(4);
  });
  it("moves one piece to the first genuinely empty spot", () => {
    const r = createWhatsMissingRound(mk(5), { difficulty: "harder", changeKind: "moved", emptySpots: ["s1", "e1", "e2"], random: seq(0) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.changes).toEqual([{ kind: "moved", pieceIds: ["p0"], answerIds: ["p0"], fromSpot: "s0", toSpot: "e1" }]);
    expect(r.round.after.find((p) => p.id === "p0")!.spot).toBe("e1");
    expect(r.round.after.slice(1)).toEqual(r.round.before.slice(1));
  });
  it("moved with no empty spot falls back to two removals", () => {
    const r = createWhatsMissingRound(mk(5), { difficulty: "harder", changeKind: "moved", emptySpots: ["s2"] });
    if (!r.ok) throw new Error("refused");
    expect(r.round.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
  });
  it("swaps two pieces' spots, both answers", () => {
    const r = createWhatsMissingRound(mk(5), { difficulty: "harder", changeKind: "swapped", random: seq(0, 0) });
    if (!r.ok) throw new Error("refused");
    expect(r.round.answers).toEqual(["p0", "p1"]);
    expect(r.round.after.find((p) => p.id === "p0")!.spot).toBe("s1");
    expect(r.round.after.find((p) => p.id === "p1")!.spot).toBe("s0");
    expect(r.round.after.slice(2)).toEqual(r.round.before.slice(2));
  });
  it("never picks identical or overlapping pieces, and never mutates pending edits", () => {
    const input: CampPieceInput[] = [
      ...mk(4),
      { id: "d1", name: "Flag", art: "/f", spot: "x1" },
      { id: "d2", name: "Flag", art: "/f", spot: "x2", overlaps: ["p0"] },
    ];
    const snap = JSON.stringify(input);
    Object.freeze(input);
    input.forEach((p) => Object.freeze(p));
    for (let i = 0; i < 10; i++) {
      const r = createWhatsMissingRound(input, { random: () => i / 10 });
      if (!r.ok) throw new Error("refused");
      expect(["p1", "p2", "p3"]).toContain(r.round.answers[0]);
    }
    expect(JSON.stringify(input)).toBe(snap);
  });
});
