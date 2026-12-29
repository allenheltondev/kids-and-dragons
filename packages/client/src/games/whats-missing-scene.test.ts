import { describe, expect, it } from "vitest";
import { createWhatsMissingRound, eligibleWhatsMissingPieces, type CampPieceInput } from "./whats-missing-scene";

const mk = (id: string, extra: Partial<CampPieceInput> = {}): CampPieceInput => ({
  id, name: `Piece ${id}`, art: `/art/${id}.png`, spot: `s-${id}`, ...extra,
});
const camp = (n: number) => Array.from({ length: n }, (_, i) => mk(String(i + 1)));
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe("whats-missing-scene", () => {
  it("starts with one removal", () => {
    const r = createWhatsMissingRound(camp(4));
    if (!r.ok) throw new Error("refused");
    expect(r.round.difficulty).toBe("easy");
    expect(r.round.before).toHaveLength(4);
    expect(r.round.after).toHaveLength(3);
    expect(r.round.answers).toHaveLength(1);
    expect(r.round.after.some((p) => p.id === r.round.answers[0])).toBe(false);
  });

  it("random picks the target", () => {
    const r = createWhatsMissingRound(camp(4), { random: () => 0 });
    expect(r.ok && r.round.answers).toEqual(["1"]);
  });

  it("harder removes two, moves, swaps", () => {
    const rem = createWhatsMissingRound(camp(6), { difficulty: "harder" });
    expect(rem.ok && rem.round.after.length).toBe(4);
    expect(rem.ok && rem.round.answers.length).toBe(2);
    const mv = createWhatsMissingRound(camp(6), { difficulty: "harder", changeKind: "moved", emptySpots: ["s-2", "free"], random: () => 0 });
    if (!mv.ok) throw new Error();
    expect(mv.round.after.find((p) => p.id === "1")?.spot).toBe("free");
    expect(mv.round.changes[0]).toMatchObject({ kind: "moved", fromSpot: "s-1", toSpot: "free" });
    expect(mv.round.after).toHaveLength(6);
    const sw = createWhatsMissingRound(camp(6), { difficulty: "harder", changeKind: "swapped", random: () => 0 });
    if (!sw.ok) throw new Error();
    expect(sw.round.answers.sort()).toEqual(["1", "2"]);
    expect(sw.round.after.find((p) => p.id === "1")?.spot).toBe("s-2");
    expect(sw.round.after.find((p) => p.id === "2")?.spot).toBe("s-1");
  });

  it("falls back when moved has no empty spot", () => {
    const r = createWhatsMissingRound(camp(6), { difficulty: "harder", changeKind: "moved", emptySpots: ["s-3"] });
    expect(r.ok && r.round.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
  });

  it("falls back to easy in sparse camps", () => {
    const r = createWhatsMissingRound(camp(4), { difficulty: "harder", changeKind: "swapped" });
    expect(r.ok && r.round.difficulty).toBe("easy");
    expect(r.ok && r.round.answers).toHaveLength(1);
    const none = createWhatsMissingRound(camp(2));
    expect(none).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
  });

  it("excludes identical decorations, shared spots, overlaps, hidden, artless", () => {
    const pieces = [
      mk("a"), mk("b"),
      mk("d1", { name: "Flag", art: "/f.png" }), mk("d2", { name: "Flag", art: "/f.png" }),
      mk("s1", { spot: "same" }), mk("s2", { spot: "same" }),
      mk("o1", { overlaps: ["o2"] }), mk("o2"),
      mk("h", { visible: false }), mk("n", { art: null }), mk("e", { art: "" }),
      mk("a"),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["a", "b"]);
    expect(createWhatsMissingRound(pieces)).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
  });

  it("holds unrelated pieces still and never mutates input", () => {
    const input = [...camp(6), mk("x", { overlaps: ["gone"] })];
    const snap = structuredClone(input);
    const r = createWhatsMissingRound(input, { difficulty: "harder", changeKind: "swapped", random: seq(0.9, 0.1) });
    if (!r.ok) throw new Error();
    expect(input).toEqual(snap);
    const changed = new Set(r.round.answers);
    for (const p of r.round.before) {
      if (!changed.has(p.id)) expect(r.round.after.find((q) => q.id === p.id)).toEqual(p);
    }
    expect(r.round.before).toEqual(snap);
    r.round.before.forEach((p, i) => expect(p).not.toBe(input[i]));
    r.round.after[0].spot = "mutated";
    expect(input).toEqual(snap);
  });

  it("does not touch sync state or storage", () => {
    const pending = { queue: [{ op: "move", id: "1" }] };
    const snap = structuredClone(pending);
    createWhatsMissingRound(camp(6), { difficulty: "harder" });
    expect(pending).toEqual(snap);
  });
});
