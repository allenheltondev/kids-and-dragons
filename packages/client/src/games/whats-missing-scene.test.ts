/**
 * What's Missing? round core (#810, epic #801): fair changes to a copy of the
 * camp. Identical decorations, overlapping pieces, shared spots, sparse camps
 * and pending offline edits, with the input asserted unchanged, every returned
 * piece a copy, and no sync work queued: the core imports nothing and writes
 * nothing, so play can never edit the real camp or the edits waiting to sync.
 */

import { describe, expect, it } from "vitest";
import type {
  CampPieceInput,
  WhatsMissingRound,
  WhatsMissingRoundOptions,
  WhatsMissingRoundResult,
} from "./whats-missing-scene";
import { createWhatsMissingRound, eligibleWhatsMissingPieces } from "./whats-missing-scene";

/** A clearly visible, distinct piece standing alone at `spot`. */
const piece = (id: string, spot: string, extra: Partial<CampPieceInput> = {}): CampPieceInput => ({
  id,
  name: `Piece ${id}`,
  art: `/assets/pieces/${id}.png`,
  spot,
  ...extra,
});

/** Six eligible pieces at six distinct spots: a camp a harder round fits. */
function camp(): CampPieceInput[] {
  return [
    piece("awning", "awning"),
    piece("lantern", "lanterns"),
    piece("blanket", "friends_corner"),
    piece("banner", "banner_pole"),
    piece("pot", "cookfire"),
    piece("trophy", "trophy_shelf"),
  ];
}

/** A random source replaying a fixed sequence, then repeating the last value. */
const sequence = (...values: number[]): (() => number) => {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
};

const first = (): number => 0;
const last = (): number => 0.999999;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** Every piece the round did not change is deep-equal between the views and still present. */
function expectUnrelatedHeldStill(round: WhatsMissingRound): void {
  const changed = new Set(round.answers);
  const beforeById = new Map(round.before.map((p) => [p.id, p]));
  for (const afterPiece of round.after) {
    if (changed.has(afterPiece.id)) continue;
    expect(afterPiece).toEqual(beforeById.get(afterPiece.id));
  }
  for (const beforePiece of round.before) {
    if (changed.has(beforePiece.id)) continue;
    expect(round.after.map((p) => p.id)).toContain(beforePiece.id);
  }
}

const round9 = (result: WhatsMissingRoundResult): WhatsMissingRound => {
  if (!result.ok) throw new Error(`expected a round, got ${JSON.stringify(result)}`);
  return result.round;
};

describe("eligibleWhatsMissingPieces (#810)", () => {
  it("collapses duplicate ids, first wins", () => {
    const original = piece("a", "s1", { name: "First" });
    const duplicate = piece("a", "s2", { name: "Second" });
    const eligible = eligibleWhatsMissingPieces([original, duplicate, piece("b", "s3"), piece("c", "s4")]);
    expect(eligible.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(eligible[0]).toEqual(original);
  });

  it("offers only clearly visible pieces with art", () => {
    const eligible = eligibleWhatsMissingPieces([
      piece("hidden", "s1", { visible: false }),
      piece("noart", "s2", { art: null }),
      piece("emptyart", "s3", { art: "" }),
      piece("shown", "s4"),
      piece("explicit", "s5", { visible: true }),
    ]);
    expect(eligible.map((p) => p.id)).toEqual(["shown", "explicit"]);
  });

  it("never offers identical decorations, but keeps same-name or same-art pieces distinct", () => {
    const eligible = eligibleWhatsMissingPieces([
      piece("a", "s1", { name: "Lantern", art: "/shared.png" }),
      piece("b", "s2", { name: "Lantern", art: "/shared.png" }), // identical to a: both out
      piece("c", "s3", { name: "Lantern", art: "/other.png" }), // same name, other art: distinct
      piece("d", "s4", { name: "Banner", art: "/shared.png" }), // same art, other name: distinct
    ]);
    expect(eligible.map((p) => p.id)).toEqual(["c", "d"]);
  });

  it("never offers a piece sharing its spot", () => {
    const eligible = eligibleWhatsMissingPieces([
      piece("a", "s1"),
      piece("b", "s1", { name: "Other", art: "/other.png" }),
      piece("c", "s2"),
    ]);
    expect(eligible.map((p) => p.id)).toEqual(["c"]);
  });

  it("drops a piece whose own overlaps name a present piece, and ignores stale ids", () => {
    const eligible = eligibleWhatsMissingPieces([
      piece("a", "s1", { overlaps: ["b"] }),
      piece("b", "s2"), // b's own list is empty: the overlap is read from each piece's own list
      piece("c", "s3", { overlaps: ["ghost"] }), // names nothing here: stale, ignored
      piece("d", "s4"),
    ]);
    expect(eligible.map((p) => p.id)).toEqual(["b", "c", "d"]);
  });

  it("returns copies, never the input's own objects", () => {
    // "a" stays eligible: its overlap names nothing in this input (stale id).
    const input = [piece("a", "s1", { overlaps: ["ghost"] }), piece("b", "s2"), piece("c", "s3")];
    const eligible = eligibleWhatsMissingPieces(input);
    expect(eligible.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(eligible[0]).not.toBe(input[0]);
    expect(eligible[0]!.overlaps).not.toBe(input[0]!.overlaps);
    eligible[0]!.name = "Mutated";
    eligible[0]!.overlaps!.push("x");
    expect(input[0]!.name).toBe("Piece a");
    expect(input[0]!.overlaps).toEqual(["ghost"]);
  });
});

describe("createWhatsMissingRound refusals (#810)", () => {
  it("refuses a sparse camp with the eligible count", () => {
    expect(createWhatsMissingRound([])).toEqual({ ok: false, reason: "too-few-pieces", have: 0 });
    const sparse = [piece("a", "s1"), piece("b", "s2"), piece("hidden", "s3", { visible: false })];
    expect(createWhatsMissingRound(sparse)).toEqual({ ok: false, reason: "too-few-pieces", have: 2 });
    // Identical decorations drain the pool: one distinct piece among three is one eligible.
    const decorations = [
      piece("a", "s1", { name: "Lantern", art: "/shared.png" }),
      piece("b", "s2", { name: "Lantern", art: "/shared.png" }),
      piece("c", "s3"),
    ];
    expect(createWhatsMissingRound(decorations)).toEqual({ ok: false, reason: "too-few-pieces", have: 1 });
  });
});

describe("easy rounds (#810)", () => {
  it("removes exactly one clearly visible piece, copying every input piece into before", () => {
    const input = [...camp(), piece("stored", "s9", { visible: false }), piece("noart", "s10", { art: null })];
    const round = round9(createWhatsMissingRound(input, { random: first }));
    expect(round.difficulty).toBe("easy");
    expect(round.before).toEqual(input); // every input piece, visible or not, copied in order
    expect(round.changes).toEqual([{ kind: "removed", pieceIds: ["awning"], answerIds: ["awning"] }]);
    expect(round.answers).toEqual(["awning"]);
    expect(round.after.map((p) => p.id)).toEqual(input.map((p) => p.id).filter((id) => id !== "awning"));
    expectUnrelatedHeldStill(round);
  });

  it("lets the injected random choose the target", () => {
    expect(round9(createWhatsMissingRound(camp(), { random: first })).answers).toEqual(["awning"]);
    expect(round9(createWhatsMissingRound(camp(), { random: last })).answers).toEqual(["trophy"]);
    expect(round9(createWhatsMissingRound(camp(), { random: sequence(0.5) })).answers).toEqual(["banner"]);
  });

  it("stays one removal whatever change kind is asked, when the difficulty is easy", () => {
    const round = round9(createWhatsMissingRound(camp(), { changeKind: "swapped", random: first }));
    expect(round.difficulty).toBe("easy");
    expect(round.changes.map((c) => c.kind)).toEqual(["removed"]);
    expect(round.answers).toHaveLength(1);
    expect(round.after).toHaveLength(round.before.length - 1);
  });

  it("holds with the default random: one eligible piece removed, the rest still", () => {
    const round = round9(createWhatsMissingRound(camp()));
    expect(round.difficulty).toBe("easy");
    expect(round.answers).toHaveLength(1);
    expect(eligibleWhatsMissingPieces(camp()).map((p) => p.id)).toContain(round.answers[0]);
    expect(round.after).toHaveLength(round.before.length - 1);
    expectUnrelatedHeldStill(round);
  });
});

describe("harder rounds (#810)", () => {
  it("falls back to an easy one-removal round on a sparse camp", () => {
    const four = camp().slice(0, 4);
    const round = round9(createWhatsMissingRound(four, { difficulty: "harder", random: first }));
    expect(round.difficulty).toBe("easy");
    expect(round.answers).toHaveLength(1);
    expect(round.after).toHaveLength(round.before.length - 1);
    // Three eligible still plays (the refusal threshold), as an easy round.
    const three = round9(createWhatsMissingRound(camp().slice(0, 3), { difficulty: "harder", random: first }));
    expect(three.difficulty).toBe("easy");
    expect(three.answers).toHaveLength(1);
  });

  it("removes two pieces by default once five are eligible", () => {
    const round = round9(createWhatsMissingRound(camp().slice(0, 5), { difficulty: "harder", random: first }));
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "removed", pieceIds: ["awning", "lantern"], answerIds: ["awning", "lantern"] },
    ]);
    expect(round.answers).toEqual(["awning", "lantern"]);
    expect(round.after.map((p) => p.id)).toEqual(["blanket", "banner", "pot"]);
    expectUnrelatedHeldStill(round);
  });

  it("moves one piece to the first genuinely empty spot, skipping occupied ones", () => {
    const round = round9(
      createWhatsMissingRound(camp(), {
        difficulty: "harder",
        changeKind: "moved",
        // "awning" is occupied (by the target itself) and does not count.
        emptySpots: ["awning", "spare_rock", "spare_log"],
        random: first,
      }),
    );
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "moved", pieceIds: ["awning"], answerIds: ["awning"], fromSpot: "awning", toSpot: "spare_rock" },
    ]);
    expect(round.answers).toEqual(["awning"]);
    const moved = round.after.find((p) => p.id === "awning")!;
    expect(moved).toEqual({ ...camp()[0]!, spot: "spare_rock" });
    expect(round.after).toHaveLength(round.before.length);
    expectUnrelatedHeldStill(round);
  });

  it("falls back to two removals when no empty spot is genuinely empty", () => {
    const occupied = round9(
      createWhatsMissingRound(camp(), {
        difficulty: "harder",
        changeKind: "moved",
        emptySpots: ["awning", "lanterns"],
        random: first,
      }),
    );
    expect(occupied.difficulty).toBe("harder");
    expect(occupied.changes.map((c) => c.kind)).toEqual(["removed"]);
    expect(occupied.answers).toHaveLength(2);
    expect(occupied.after).toHaveLength(occupied.before.length - 2);
    // No emptySpots offered at all: same fallback.
    const none = round9(createWhatsMissingRound(camp(), { difficulty: "harder", changeKind: "moved", random: first }));
    expect(none.changes.map((c) => c.kind)).toEqual(["removed"]);
    expect(none.answers).toHaveLength(2);
  });

  it("swaps two pieces, both answers, everything else held still", () => {
    const round = round9(createWhatsMissingRound(camp(), { difficulty: "harder", changeKind: "swapped", random: first }));
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toEqual([
      { kind: "swapped", pieceIds: ["awning", "lantern"], answerIds: ["awning", "lantern"] },
    ]);
    expect(round.answers).toEqual(["awning", "lantern"]);
    const byId = new Map(round.after.map((p) => [p.id, p]));
    expect(byId.get("awning")!.spot).toBe("lanterns");
    expect(byId.get("lantern")!.spot).toBe("awning");
    // Only the spot moved: names, art and flags are untouched.
    expect(byId.get("awning")).toEqual({ ...camp()[0]!, spot: "lanterns" });
    expect(byId.get("lantern")).toEqual({ ...camp()[1]!, spot: "awning" });
    expectUnrelatedHeldStill(round);
  });
});

describe("held still, including rotating friends (#810)", () => {
  it("keeps friends and every unrelated detail deep-equal between the views", () => {
    const friends = [piece("friend:pip", "log_left", { name: "Pip" }), piece("friend:fern", "log_right", { name: "Fern" })];
    const input = [...camp(), ...friends];
    for (const options of [
      { random: first },
      { difficulty: "harder", random: first },
      { difficulty: "harder", changeKind: "moved", emptySpots: ["spare_rock"], random: first },
      { difficulty: "harder", changeKind: "swapped", random: first },
    ] satisfies WhatsMissingRoundOptions[]) {
      const round = round9(createWhatsMissingRound(input, options));
      const beforeFriends = round.before.filter((p) => p.id.startsWith("friend:"));
      const afterFriends = round.after.filter((p) => p.id.startsWith("friend:"));
      // The friends' rotation is not a change: they stand exactly as they did.
      expect(afterFriends).toEqual(beforeFriends);
      expectUnrelatedHeldStill(round);
    }
  });
});

describe("no mutation and no new sync work (#810, epic #801)", () => {
  it("never mutates the input, even deep-frozen, across every round kind", () => {
    const input = deepFreeze([
      ...camp(),
      piece("dup", "s7"),
      piece("dup", "s8", { name: "Stale copy" }), // duplicate id: collapses, first wins
      piece("hidden", "s9", { visible: false }),
      piece("tangled", "s10", { overlaps: ["awning"] }),
    ]);
    const snapshot = JSON.stringify(input);
    for (const options of [
      {},
      { random: first },
      { difficulty: "harder", random: last },
      { difficulty: "harder", changeKind: "moved", emptySpots: ["spare_rock"], random: sequence(0.3, 0.7) },
      { difficulty: "harder", changeKind: "swapped", random: first },
      { difficulty: "harder", changeKind: "moved", emptySpots: [], random: first },
    ] satisfies WhatsMissingRoundOptions[]) {
      createWhatsMissingRound(input, options);
    }
    createWhatsMissingRound(deepFreeze([piece("a", "s1")])); // refusal path
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("returns copies that share nothing with the input or with each other", () => {
    const input = camp();
    const round = round9(createWhatsMissingRound(input, { random: first }));
    expect(round.before[0]).not.toBe(input[0]);
    expect(round.after[0]).not.toBe(input[1]);
    round.before[0]!.name = "Mutated before";
    round.after[0]!.name = "Mutated after";
    expect(input[0]!.name).toBe("Piece awning");
    expect(input[1]!.name).toBe("Piece lantern");
    // before and after hold independent copies of an unchanged piece.
    const shared = round.before.find((p) => p.id === "blanket")!;
    const sharedAfter = round.after.find((p) => p.id === "blanket")!;
    expect(sharedAfter).not.toBe(shared);
    shared.name = "Only before changes";
    expect(sharedAfter.name).toBe("Piece blanket");
  });

  it("builds rounds on copies when offline edits are pending, and queues nothing", () => {
    // A saved book's camp with local edits waiting to sync: spots moved locally,
    // a stale duplicate of an edited piece, a piece not yet synced into view.
    const pending: CampPieceInput[] = [
      piece("awning", "spare_rock", { name: "Awning (moved locally)" }),
      piece("awning", "awning"), // stale pre-edit copy: duplicate id, first wins
      piece("lantern", "lanterns"),
      piece("blanket", "friends_corner"),
      piece("banner", "banner_pole"),
      piece("pot", "cookfire"),
      piece("trophy", "trophy_shelf", { visible: false }), // hidden locally, not yet shared
    ];
    const snapshot = JSON.stringify(pending);
    // A fresh random source per call: same input and same rolls, same round.
    const options = (): WhatsMissingRoundOptions => ({
      difficulty: "harder",
      changeKind: "swapped",
      random: sequence(0.2, 0.8),
    });
    const one = createWhatsMissingRound(pending, options());
    const two = createWhatsMissingRound(pending, options());
    // Same input and same injected random, same round: no hidden state, nothing accumulated.
    expect(two).toEqual(one);
    expect(one.ok).toBe(true);
    // The pending edits themselves are untouched, and nothing was written back.
    expect(JSON.stringify(pending)).toBe(snapshot);
    // The round is plain data: it serializes and round-trips, queueing no sync work.
    expect(JSON.parse(JSON.stringify(one))).toEqual(one);
    const round = round9(one);
    expect(round.before).toEqual([pending[0]!, pending[2]!, pending[3]!, pending[4]!, pending[5]!, pending[6]!]);
    expectUnrelatedHeldStill(round);
  });
});
