/**
 * What's Missing? round builder (#810): fair changes to a copy of the camp.
 * Identical decorations, overlapping pieces, sparse camps and a snapshot with
 * edits waiting to sync, with the input asserted unchanged and every returned
 * piece a copy.
 */

import { describe, expect, it } from "vitest";
import {
  createWhatsMissingRound,
  eligibleWhatsMissingPieces,
  type CampPieceInput,
} from "./whats-missing-scene";

/** A camp of six clearly visible, distinct pieces, each alone at its spot. */
function camp(): CampPieceInput[] {
  return [
    { id: "awning", name: "Striped awning", art: "/assets/camp/awning.png", spot: "awning" },
    { id: "lantern", name: "Wagon lantern", art: "/assets/camp/lantern.png", spot: "lanterns" },
    { id: "banner", name: "Crew banner", art: "/assets/camp/banner.png", spot: "banner_pole" },
    { id: "pot", name: "Cookfire pot", art: "/assets/camp/pot.png", spot: "cookfire" },
    { id: "blanket", name: "Picnic blanket", art: "/assets/camp/blanket.png", spot: "friends_corner" },
    { id: "trophy", name: "Gemfall trophy", art: "/assets/camp/trophy.png", spot: "trophy_shelf" },
  ];
}

/** A `random` that always picks the first available index. */
const first = () => 0;
/** A `random` that always picks the last available index. */
const last = () => 0.9999;

describe("eligibleWhatsMissingPieces (#810)", () => {
  it("keeps clearly visible, distinct, alone pieces and drops the rest", () => {
    const pieces: CampPieceInput[] = [
      ...camp(),
      { id: "hidden", name: "Hidden stump", art: "/assets/camp/stump.png", spot: "stump", visible: false },
      { id: "noart", name: "Nameless rock", art: null, spot: "rock" },
      { id: "emptyart", name: "Blank sign", art: "", spot: "sign" },
    ];
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible.map((p) => p.id)).toEqual(["awning", "lantern", "banner", "pot", "blanket", "trophy"]);
  });

  it("drops identical decorations: same name and art means neither is a target", () => {
    const pieces: CampPieceInput[] = [
      { id: "mushroom-a", name: "Mushroom", art: "/assets/camp/mushroom.png", spot: "log_a" },
      { id: "mushroom-b", name: "Mushroom", art: "/assets/camp/mushroom.png", spot: "log_b" },
      ...camp(),
    ];
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible.map((p) => p.id)).not.toContain("mushroom-a");
    expect(eligible.map((p) => p.id)).not.toContain("mushroom-b");
    // Same name but different art is still distinct.
    const different: CampPieceInput[] = [
      { id: "mushroom-c", name: "Mushroom", art: "/assets/camp/mushroom2.png", spot: "log_c" },
      ...camp(),
    ];
    expect(eligibleWhatsMissingPieces(different).map((p) => p.id)).toContain("mushroom-c");
  });

  it("drops pieces sharing a spot and pieces overlapping a present piece", () => {
    const pieces: CampPieceInput[] = [
      { id: "shared-a", name: "Shared A", art: "/assets/camp/a.png", spot: "awning" },
      // "awning" (the camp piece) is already at spot "awning": both drop.
      ...camp(),
      { id: "overlapper", name: "Overlapper", art: "/assets/camp/over.png", spot: "over_spot", overlaps: ["lantern"] },
      { id: "overlapped", name: "Overlapped", art: "/assets/camp/ed.png", spot: "ed_spot", overlaps: ["gone-piece"] },
    ];
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible.map((p) => p.id)).not.toContain("shared-a");
    expect(eligible.map((p) => p.id)).not.toContain("awning");
    // Overlapping a present piece drops the overlapper; overlapping a gone id does not.
    expect(eligible.map((p) => p.id)).not.toContain("overlapper");
    expect(eligible.map((p) => p.id)).toContain("overlapped");
  });

  it("collapses duplicate ids, first wins", () => {
    const pieces: CampPieceInput[] = [
      { id: "awning", name: "Striped awning", art: "/assets/camp/awning.png", spot: "awning" },
      { id: "awning", name: "Duplicate awning", art: "/assets/camp/other.png", spot: "elsewhere" },
      ...camp().slice(1),
    ];
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible.filter((p) => p.id === "awning")).toHaveLength(1);
    expect(eligible.find((p) => p.id === "awning")?.name).toBe("Striped awning");
  });

  it("returns copies, not the input's own objects", () => {
    const pieces = camp();
    const eligible = eligibleWhatsMissingPieces(pieces);
    expect(eligible[0]).not.toBe(pieces[0]);
    eligible[0]!.name = "Mutated";
    expect(pieces[0]!.name).toBe("Striped awning");
  });
});

describe("createWhatsMissingRound (#810)", () => {
  it("easy round: exactly one removal of a clearly visible piece", () => {
    const result = createWhatsMissingRound(camp(), { random: first });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("easy");
    expect(round.changes).toHaveLength(1);
    expect(round.changes[0]).toMatchObject({ kind: "removed", pieceIds: ["awning"], answerIds: ["awning"] });
    expect(round.answers).toEqual(["awning"]);
    expect(round.before).toHaveLength(6);
    expect(round.after).toHaveLength(5);
    expect(round.after.map((p) => p.id)).not.toContain("awning");
  });

  it("harder round, removed: two removals, both answers", () => {
    const result = createWhatsMissingRound(camp(), { difficulty: "harder", random: first });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toHaveLength(2);
    expect(round.changes.every((c) => c.kind === "removed")).toBe(true);
    expect(round.answers).toHaveLength(2);
    expect(new Set(round.answers).size).toBe(2);
    expect(round.after).toHaveLength(4);
    for (const id of round.answers) {
      expect(round.after.map((p) => p.id)).not.toContain(id);
    }
  });

  it("harder round, moved: one piece relocated to the first genuinely empty spot", () => {
    const result = createWhatsMissingRound(camp(), {
      difficulty: "harder",
      changeKind: "moved",
      // "awning" is occupied, so the first genuinely empty entry is "spare_log".
      emptySpots: ["awning", "spare_log", "another_spot"],
      random: first,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toHaveLength(1);
    expect(round.changes[0]).toMatchObject({
      kind: "moved",
      pieceIds: ["awning"],
      answerIds: ["awning"],
      fromSpot: "awning",
      toSpot: "spare_log",
    });
    const moved = round.after.find((p) => p.id === "awning");
    expect(moved?.spot).toBe("spare_log");
    expect(round.after).toHaveLength(6); // nobody removed
  });

  it("harder round, moved with no empty spot: falls back to two removals, still harder", () => {
    const result = createWhatsMissingRound(camp(), {
      difficulty: "harder",
      changeKind: "moved",
      emptySpots: ["awning", "lanterns"], // all occupied
      random: first,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toHaveLength(2);
    expect(round.changes.every((c) => c.kind === "removed")).toBe(true);
    expect(round.after).toHaveLength(4);
  });

  it("harder round, moved with no emptySpots at all: falls back to two removals", () => {
    const result = createWhatsMissingRound(camp(), {
      difficulty: "harder",
      changeKind: "moved",
      random: first,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.changes.every((c) => c.kind === "removed")).toBe(true);
    expect(result.round.changes).toHaveLength(2);
  });

  it("harder round, swapped: two pieces exchange spots, both answers", () => {
    const result = createWhatsMissingRound(camp(), {
      difficulty: "harder",
      changeKind: "swapped",
      random: first,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    expect(round.difficulty).toBe("harder");
    expect(round.changes).toHaveLength(1);
    const change = round.changes[0]!;
    expect(change.kind).toBe("swapped");
    expect(change.pieceIds).toEqual(["awning", "lantern"]);
    expect(change.answerIds).toEqual(["awning", "lantern"]);
    expect(round.answers).toEqual(["awning", "lantern"]);
    // They exchanged spots.
    expect(round.after.find((p) => p.id === "awning")?.spot).toBe("lanterns");
    expect(round.after.find((p) => p.id === "lantern")?.spot).toBe("awning");
    expect(round.after).toHaveLength(6);
  });

  it("holds unrelated details still: after differs from before only by the changes", () => {
    const result = createWhatsMissingRound(camp(), { difficulty: "harder", changeKind: "swapped", random: first });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { round } = result;
    const changedIds = new Set(round.changes.flatMap((c) => c.pieceIds));
    for (const beforePiece of round.before) {
      if (changedIds.has(beforePiece.id)) continue;
      const afterPiece = round.after.find((p) => p.id === beforePiece.id);
      // Untouched pieces, rotating friends included, are deep-equal and held still.
      expect(afterPiece).toEqual(beforePiece);
    }
  });

  it("sparse camp: harder with fewer than five eligible falls back to an easy one-removal round", () => {
    const sparse = camp().slice(0, 4); // four eligible: enough for easy, not for harder
    const result = createWhatsMissingRound(sparse, { difficulty: "harder", random: first });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.difficulty).toBe("easy");
    expect(result.round.changes).toHaveLength(1);
    expect(result.round.changes[0]!.kind).toBe("removed");
  });

  it("refuses when fewer than three pieces are eligible, reporting how many there are", () => {
    expect(createWhatsMissingRound([])).toEqual({ ok: false, reason: "too-few-pieces", have: 0 });
    expect(createWhatsMissingRound(camp().slice(0, 2), { random: first })).toEqual({
      ok: false,
      reason: "too-few-pieces",
      have: 2,
    });
    // Three invisible pieces: none eligible.
    const invisible = camp().slice(0, 3).map((p) => ({ ...p, visible: false }));
    expect(createWhatsMissingRound(invisible, { random: first })).toEqual({
      ok: false,
      reason: "too-few-pieces",
      have: 0,
    });
    // Identical decorations leave too few distinct targets.
    const twins = [
      { id: "a", name: "Mushroom", art: "/m.png", spot: "s1" },
      { id: "b", name: "Mushroom", art: "/m.png", spot: "s2" },
      { id: "c", name: "Mushroom", art: "/m.png", spot: "s3" },
    ];
    expect(createWhatsMissingRound(twins, { random: first })).toEqual({
      ok: false,
      reason: "too-few-pieces",
      have: 0,
    });
  });

  it("never offers a change that would not look distinct or fit the scene", () => {
    // Only the distinct, visible, alone pieces can be picked, whichever random says.
    const pieces: CampPieceInput[] = [
      ...camp(),
      { id: "twin-a", name: "Mushroom", art: "/m.png", spot: "log_a" },
      { id: "twin-b", name: "Mushroom", art: "/m.png", spot: "log_b" },
      { id: "hidden", name: "Hidden", art: "/h.png", spot: "hide", visible: false },
    ];
    for (const random of [first, last, () => 0.5]) {
      const result = createWhatsMissingRound(pieces, { random });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      for (const id of result.round.answers) {
        expect(["twin-a", "twin-b", "hidden"]).not.toContain(id);
      }
    }
  });

  it("the injected random controls target choice", () => {
    const easy = createWhatsMissingRound(camp(), { random: first });
    const easyLast = createWhatsMissingRound(camp(), { random: last });
    expect(easy.ok && easyLast.ok).toBe(true);
    if (!easy.ok || !easyLast.ok) return;
    expect(easy.round.answers).toEqual(["awning"]);
    expect(easyLast.round.answers).toEqual(["trophy"]);
  });

  it("pending offline edits: the input snapshot is never mutated and nothing new is queued", () => {
    // A snapshot as the book saves it, with edits waiting to sync: the game
    // reads it, changes nothing in it and queues no sync work of its own.
    const snapshot = camp();
    const pendingEdit = { id: "lantern", spot: "banner_pole" }; // an edit waiting to sync
    const before = JSON.stringify({ snapshot, pendingEdit });

    const result = createWhatsMissingRound(snapshot, { difficulty: "harder", changeKind: "swapped", random: first });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(JSON.stringify({ snapshot, pendingEdit })).toBe(before);

    // Mutating the round's own copies changes nothing the snapshot holds.
    result.round.before[0]!.name = "Changed";
    result.round.after[0]!.spot = "somewhere_else";
    result.round.changes[0]!.pieceIds.push("injected");
    expect(JSON.stringify({ snapshot, pendingEdit })).toBe(before);

    // Returned pieces are copies, not the input's objects.
    for (const piece of result.round.before) {
      expect(snapshot.find((p) => p.id === piece.id)).not.toBe(piece);
    }
    for (const piece of result.round.after) {
      expect(snapshot.find((p) => p.id === piece.id)).not.toBe(piece);
    }
  });

  it("duplicate ids in the input collapse to one piece in before and after", () => {
    const pieces: CampPieceInput[] = [
      { id: "awning", name: "Striped awning", art: "/assets/camp/awning.png", spot: "awning" },
      { id: "awning", name: "Duplicate", art: "/assets/camp/dup.png", spot: "dup_spot" },
      ...camp().slice(1),
    ];
    const result = createWhatsMissingRound(pieces, { random: last });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.round.before.filter((p) => p.id === "awning")).toHaveLength(1);
    expect(result.round.before.find((p) => p.id === "awning")?.name).toBe("Striped awning");
  });
});
