/**
 * The "What's Missing?" round core (#810): fair changes to a copy of the
 * camp. Identical decorations, overlapping pieces, sparse camps and pending
 * offline edits, with the input asserted unchanged and every returned piece a
 * copy — no mutation, no new sync work.
 */

import { describe, expect, it } from "vitest";
import type { CampPieceInput } from "./whats-missing-scene";
import { createWhatsMissingRound, eligibleWhatsMissingPieces } from "./whats-missing-scene";

let nextId = 0;
function piece(over: Partial<CampPieceInput> & { spot: string }): CampPieceInput {
  nextId += 1;
  return {
    id: over.id ?? `piece-${nextId}`,
    name: over.name ?? `Piece ${nextId}`,
    art: over.art === undefined ? `/assets/pieces/${nextId}.png` : over.art,
    spot: over.spot,
    ...(over.visible !== undefined ? { visible: over.visible } : {}),
    ...(over.overlaps !== undefined ? { overlaps: over.overlaps } : {}),
  };
}

/** Five eligible pieces, each alone at its own spot, for harder rounds. */
function camp(count = 5): CampPieceInput[] {
  return Array.from({ length: count }, (_, i) =>
    piece({ id: `p${i}`, name: `Piece ${i}`, art: `/assets/pieces/p${i}.png`, spot: `spot-${i}` }),
  );
}

/** A random that walks a scripted list of fractions, then repeats the last. */
function scripted(...values: number[]): () => number {
  let i = 0;
  return () => {
    const value = values[Math.min(i, values.length - 1)] ?? 0;
    i += 1;
    return value;
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}

describe("eligibleWhatsMissingPieces (#810)", () => {
  it("keeps clearly visible, distinct, alone, non-overlapping pieces, in input order", () => {
    const pieces = camp(3);
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["p0", "p1", "p2"]);
  });

  it("drops pieces that are not visible or have no art", () => {
    const pieces = [
      piece({ id: "hidden", spot: "s0", visible: false }),
      piece({ id: "no-art", spot: "s1", art: null }),
      piece({ id: "empty-art", spot: "s2", art: "" }),
      piece({ id: "shown", spot: "s3" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["shown"]);
  });

  it("makes identical decorations ineligible, both of them", () => {
    const pieces = [
      piece({ id: "flag-a", name: "Bunting", art: "/assets/pieces/bunting.png", spot: "s0" }),
      piece({ id: "flag-b", name: "Bunting", art: "/assets/pieces/bunting.png", spot: "s1" }),
      piece({ id: "lantern", name: "Lantern", art: "/assets/pieces/lantern.png", spot: "s2" }),
    ];
    // Same name but different art stays distinct; same art but different name too.
    const almost = [
      ...pieces,
      piece({ id: "flag-c", name: "Bunting", art: "/assets/pieces/other.png", spot: "s3" }),
      piece({ id: "flag-d", name: "Pennant", art: "/assets/pieces/bunting.png", spot: "s4" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["lantern"]);
    expect(eligibleWhatsMissingPieces(almost).map((p) => p.id)).toEqual([
      "lantern",
      "flag-c",
      "flag-d",
    ]);
  });

  it("drops pieces sharing a spot, so a change never stacks two pieces", () => {
    const pieces = [
      piece({ id: "a", spot: "same" }),
      piece({ id: "b", spot: "same" }),
      piece({ id: "c", spot: "other" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["c"]);
  });

  it("drops a piece overlapping a present piece, and ignores stale overlap ids", () => {
    const pieces = [
      piece({ id: "over", spot: "s0", overlaps: ["under"] }),
      piece({ id: "under", spot: "s1" }),
      piece({ id: "stale", spot: "s2", overlaps: ["gone-from-camp"] }),
      piece({ id: "free", spot: "s3" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["under", "stale", "free"]);
  });

  it("does not count an overlap on a piece that is not present in the scene", () => {
    const pieces = [
      piece({ id: "over", spot: "s0", overlaps: ["stored-away"] }),
      piece({ id: "stored-away", spot: "s1", visible: false }),
      piece({ id: "free", spot: "s2" }),
    ];
    expect(eligibleWhatsMissingPieces(pieces).map((p) => p.id)).toEqual(["over", "free"]);
  });

  it("collapses duplicate ids, first wins, as a pending offline edit reads", () => {
    const first = piece({ id: "dup", name: "First", spot: "s0" });
    const edit = piece({ id: "dup", name: "Edited offline", spot: "s9" });
    const pieces = [first, edit, piece({ id: "other", spot: "s1" })];
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible.map((p) => p.id)).toEqual(["dup", "other"]);
    expect(eligible[0]).toMatchObject({ name: "First", spot: "s0" });
  });

  it("returns copies: mutating them never reaches the input", () => {
    const pieces = camp(3);
    const snapshot = JSON.stringify(pieces);
    const eligible = eligibleWhatsMissingPieces(pieces);
    eligible[0]!.name = "Mutated";
    eligible[0]!.overlaps?.push("x");
    expect(JSON.stringify(pieces)).toBe(snapshot);
    expect(eligible[0]).not.toBe(pieces[0]);
  });
});

describe("createWhatsMissingRound (#810)", () => {
  it("refuses a sparse camp below three eligible pieces, with the eligible count", () => {
    expect(createWhatsMissingRound(camp(2))).toEqual({
      ok: false,
      reason: "too-few-pieces",
      have: 2,
    });
    // Ineligible pieces do not count toward the three.
    const mostlyHidden = [
      ...camp(2),
      piece({ id: "hidden", spot: "s9", visible: false }),
      piece({ id: "twin-a", name: "Twin", art: "/t.png", spot: "s10" }),
      piece({ id: "twin-b", name: "Twin", art: "/t.png", spot: "s11" }),
    ];
    expect(createWhatsMissingRound(mostlyHidden)).toEqual({
      ok: false,
      reason: "too-few-pieces",
      have: 2,
    });
    expect(createWhatsMissingRound([])).toEqual({ ok: false, reason: "too-few-pieces", have: 0 });
  });

  it("plays easy by default: exactly one removal of an eligible piece", () => {
    const pieces = camp(4);
    const result = createWhatsMissingRound(pieces, { random: () => 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("easy");
    expect(round.changes).toEqual([{ kind: "removed", pieceIds: ["p0"], answerIds: ["p0"] }]);
    expect(round.answers).toEqual(["p0"]);
    // before is a copy of every input piece; after differs only by the removal.
    expect(round.before).toEqual(pieces);
    expect(round.before).toHaveLength(4);
    expect(round.after.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    // Unrelated pieces are deep-equal and held still.
    for (const id of ["p1", "p2", "p3"]) {
      expect(round.after.find((p) => p.id === id)).toEqual(round.before.find((p) => p.id === id));
    }
  });

  it("ignores changeKind on an easy round: still exactly one removal", () => {
    const result = createWhatsMissingRound(camp(6), {
      difficulty: "easy",
      changeKind: "swapped",
      random: () => 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.difficulty).toBe("easy");
    expect(result.round.changes).toHaveLength(1);
    expect(result.round.changes[0]).toMatchObject({ kind: "removed" });
  });

  it("falls back to an easy one-removal round when a harder camp has under five eligible", () => {
    const result = createWhatsMissingRound(camp(4), {
      difficulty: "harder",
      changeKind: "swapped",
      random: () => 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.difficulty).toBe("easy");
    expect(result.round.changes).toEqual([{ kind: "removed", pieceIds: ["p0"], answerIds: ["p0"] }]);
    expect(result.round.answers).toEqual(["p0"]);
  });

  it("plays harder removed as two removals, each change naming its answer", () => {
    const result = createWhatsMissingRound(camp(5), {
      difficulty: "harder",
      random: scripted(0, 0),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "removed", pieceIds: ["p0"], answerIds: ["p0"] },
      { kind: "removed", pieceIds: ["p1"], answerIds: ["p1"] },
    ]);
    expect(round.answers).toEqual(["p0", "p1"]);
    expect(round.after.map((p) => p.id)).toEqual(["p2", "p3", "p4"]);
  });

  it("moves one piece to the first genuinely empty spot, skipping occupied entries", () => {
    const pieces = camp(5);
    const result = createWhatsMissingRound(pieces, {
      difficulty: "harder",
      changeKind: "moved",
      // spot-0 is occupied (by p0 itself), spot-9 by nothing: spot-9 wins.
      emptySpots: ["spot-0", "spot-2", "spot-9"],
      random: () => 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      {
        kind: "moved",
        pieceIds: ["p0"],
        answerIds: ["p0"],
        fromSpot: "spot-0",
        toSpot: "spot-9",
      },
    ]);
    expect(round.answers).toEqual(["p0"]);
    expect(round.after).toHaveLength(5);
    expect(round.after.find((p) => p.id === "p0")).toMatchObject({ spot: "spot-9" });
    // Everything else held still, deep-equal.
    for (const id of ["p1", "p2", "p3", "p4"]) {
      expect(round.after.find((p) => p.id === id)).toEqual(round.before.find((p) => p.id === id));
    }
  });

  it("falls back to two removals when a move finds no genuinely empty spot", () => {
    const result = createWhatsMissingRound(camp(5), {
      difficulty: "harder",
      changeKind: "moved",
      emptySpots: ["spot-0", "spot-1"],
      random: scripted(0, 0),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.difficulty).toBe("harder");
    expect(result.round.changes).toEqual([
      { kind: "removed", pieceIds: ["p0"], answerIds: ["p0"] },
      { kind: "removed", pieceIds: ["p1"], answerIds: ["p1"] },
    ]);
    // No emptySpots at all falls back the same way.
    const none = createWhatsMissingRound(camp(5), {
      difficulty: "harder",
      changeKind: "moved",
      random: scripted(0, 0),
    });
    expect(none.ok).toBe(true);
    if (!none.ok) return;
    expect(none.round.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
  });

  it("swaps two pieces' spots, both answers, and holds everything else still", () => {
    const result = createWhatsMissingRound(camp(5), {
      difficulty: "harder",
      changeKind: "swapped",
      random: scripted(0, 0),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "swapped", pieceIds: ["p0", "p1"], answerIds: ["p0", "p1"] },
    ]);
    expect(round.answers).toEqual(["p0", "p1"]);
    expect(round.after.find((p) => p.id === "p0")).toMatchObject({ spot: "spot-1" });
    expect(round.after.find((p) => p.id === "p1")).toMatchObject({ spot: "spot-0" });
    for (const id of ["p2", "p3", "p4"]) {
      expect(round.after.find((p) => p.id === id)).toEqual(round.before.find((p) => p.id === id));
    }
  });

  it("lets the injected random choose the targets", () => {
    const pieces = camp(5);
    const first = createWhatsMissingRound(pieces, { random: () => 0 });
    const last = createWhatsMissingRound(pieces, { random: () => 0.999999 });
    expect(first.ok && first.round.answers).toEqual(["p0"]);
    expect(last.ok && last.round.answers).toEqual(["p4"]);
    // Two picks walk the script: the second comes from the rest.
    const two = createWhatsMissingRound(pieces, {
      difficulty: "harder",
      random: scripted(0.999999, 0),
    });
    expect(two.ok && two.round.answers).toEqual(["p4", "p0"]);
    // Distinct targets however the script lands.
    const same = createWhatsMissingRound(pieces, {
      difficulty: "harder",
      random: () => 0.999999,
    });
    expect(same.ok && new Set(same.round.answers).size).toBe(2);
  });

  it("never targets an ineligible piece, however the random lands", () => {
    const pieces = [
      ...camp(3),
      piece({ id: "twin-a", name: "Twin", art: "/t.png", spot: "s10" }),
      piece({ id: "twin-b", name: "Twin", art: "/t.png", spot: "s11" }),
      piece({ id: "hidden", spot: "s12", visible: false }),
      piece({ id: "over", spot: "s13", overlaps: ["p0"] }),
    ];
    for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) {
      const result = createWhatsMissingRound(pieces, {
        difficulty: "harder",
        changeKind: "swapped",
        random: () => r,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      for (const id of result.round.answers) {
        expect(["p0", "p1", "p2"]).toContain(id);
      }
    }
  });
});

describe("no mutation, no new sync work (#810)", () => {
  it("leaves the input untouched, even deep-frozen with a pending offline edit", () => {
    const pieces = deepFreeze([
      ...camp(4),
      // A pending offline edit: the same piece again, changed, plus a stale overlap id.
      piece({ id: "p0", name: "Edited offline", spot: "spot-9" }),
      piece({ id: "p1", spot: "spot-1", overlaps: ["piece-gone"] }),
    ]);
    const snapshot = JSON.stringify(pieces);
    for (const options of [
      {},
      { difficulty: "harder" as const },
      { difficulty: "harder" as const, changeKind: "moved" as const, emptySpots: ["spot-9"] },
      { difficulty: "harder" as const, changeKind: "swapped" as const },
    ]) {
      createWhatsMissingRound(pieces, { ...options, random: scripted(0.3, 0.7) });
      eligibleWhatsMissingPieces(pieces);
    }
    expect(JSON.stringify(pieces)).toBe(snapshot);
  });

  it("builds the round on the collapsed camp, first edit winning", () => {
    const pieces = [
      ...camp(4),
      piece({ id: "p0", name: "Edited offline", spot: "spot-9" }),
    ];
    const result = createWhatsMissingRound(pieces, { random: () => 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // One p0 in the views, the first version of it, not the pending edit.
    expect(result.round.before.map((p) => p.id)).toEqual(["p0", "p1", "p2", "p3"]);
    expect(result.round.before[0]).toMatchObject({ name: "Piece 0", spot: "spot-0" });
  });

  it("returns copies throughout: mutating a round never reaches the input or its other view", () => {
    const pieces = camp(5);
    const snapshot = JSON.stringify(pieces);
    const result = createWhatsMissingRound(pieces, {
      difficulty: "harder",
      changeKind: "swapped",
      random: scripted(0, 0),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    round.before[0]!.name = "Mutated before";
    round.after[0]!.spot = "mutated-spot";
    round.changes[0]!.answerIds.push("extra");
    round.answers.push("extra");
    expect(JSON.stringify(pieces)).toBe(snapshot);
    // The two views share no piece references either.
    expect(round.before[1]).not.toBe(round.after[1]);
    expect(round.before.map((p) => p.id)).toEqual(["p0", "p1", "p2", "p3", "p4"]);
  });

  it("holds unrelated details still, including pieces that would rotate", () => {
    // A friend figure among the pieces, and an owned-but-unplaced piece: both
    // must read identical in before and after, whatever the change.
    const pieces = [
      ...camp(5),
      piece({ id: "friend-bun", name: "Bun", art: "/assets/friends/bun.png", spot: "friends" }),
      piece({ id: "stored", name: "Stored", art: "/assets/pieces/stored.png", spot: "", visible: false }),
    ];
    for (const changeKind of ["removed", "moved", "swapped"] as const) {
      const result = createWhatsMissingRound(pieces, {
        difficulty: "harder",
        changeKind,
        emptySpots: ["spare-spot"],
        random: scripted(0.2, 0.8),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const { round } = result;
      const changed = new Set(round.changes.flatMap((c) => c.pieceIds));
      expect(round.before).toHaveLength(round.after.length + (changeKind === "removed" ? 2 : 0));
      for (const before of round.before) {
        if (changed.has(before.id)) continue;
        expect(round.after.find((p) => p.id === before.id)).toEqual(before);
      }
      // The answers are exactly the union of the changes' answer ids.
      expect(round.answers).toEqual([...new Set(round.changes.flatMap((c) => c.answerIds))]);
    }
  });
});
