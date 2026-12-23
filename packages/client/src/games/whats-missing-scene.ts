/**
 * The pure core of the Camp Games "What's Missing?" round (#810, epic #801,
 * on the #802 catalog): before and after views of the selected crew's camp,
 * built on copies so play never touches the real layout or edits waiting to
 * sync.
 *
 * A round shows the camp, then the camp with a change, and asks what is
 * missing. Easy rounds (the default) remove exactly one clearly visible
 * object. Harder rounds remove two, move one piece to a genuinely empty spot,
 * or swap two pieces' spots. Only changes that look distinct and fit the
 * scene are offered, so a change target must be:
 *
 * - clearly visible: `visible !== false` and a non-empty `art` (a piece with
 *   no picture cannot be noticed missing);
 * - distinct: no other piece shares its name and art — two identical
 *   decorations would make the answer ambiguous, so both are ineligible;
 * - alone in its `spot`: another piece at the same spot would stack with it;
 * - overlapping no present piece: a piece drawn over a piece that stands in
 *   the scene (`visible !== false`) would change two things at once. An
 *   `overlaps` id that no input piece holds is stale and dropped, never
 *   substituted.
 *
 * Duplicate ids collapse (first wins), so a save with a pending offline edit
 * still reads as one camp. Fewer than three eligible pieces refuses the round
 * (`too-few-pieces`, with `have` the eligible count); a harder round needs at
 * least five and otherwise falls back to an easy one-removal round. A move
 * with no genuinely empty `emptySpots` entry (occupied spots do not count)
 * falls back to two removals.
 *
 * The input is never mutated and every returned piece is a copy: `before`
 * holds a copy of every input piece, and `after` differs only by the changes —
 * unrelated pieces are deep-equal and held still (rotating friends included).
 * Nothing here writes and no gameplay state is queued anywhere (epic #801:
 * play never edits the real camp).
 */

export interface CampPieceInput {
  id: string;
  name: string;
  art: string | null;
  spot: string;
  visible?: boolean;
  overlaps?: string[];
}

export type WhatsMissingDifficulty = "easy" | "harder";
export type WhatsMissingChangeKind = "removed" | "moved" | "swapped";

export interface WhatsMissingChange {
  kind: WhatsMissingChangeKind;
  pieceIds: string[];
  answerIds: string[];
  fromSpot?: string;
  toSpot?: string;
}

export interface WhatsMissingRound {
  before: CampPieceInput[];
  after: CampPieceInput[];
  changes: WhatsMissingChange[];
  answers: string[];
  difficulty: WhatsMissingDifficulty;
}

export interface WhatsMissingOptions {
  difficulty?: WhatsMissingDifficulty;
  changeKind?: WhatsMissingChangeKind;
  emptySpots?: string[];
  random?: () => number;
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

/** A piece stands in the scene unless the save says it is not visible. */
const isPresent = (piece: CampPieceInput): boolean => piece.visible !== false;

/** A piece can be noticed missing only when it has a picture to show. */
const hasArt = (piece: CampPieceInput): boolean =>
  typeof piece.art === "string" && piece.art.length > 0;

/** Duplicate ids collapse, first wins, so a pending offline edit reads once. */
function collapsePieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const seen = new Set<string>();
  const unique: CampPieceInput[] = [];
  for (const piece of pieces) {
    if (seen.has(piece.id)) continue;
    seen.add(piece.id);
    unique.push(piece);
  }
  return unique;
}

/** A copy no caller can mutate back into the save, overlaps array included. */
function copyPiece(piece: CampPieceInput): CampPieceInput {
  return { ...piece, ...(piece.overlaps ? { overlaps: [...piece.overlaps] } : {}) };
}

/** The pieces a change may target, in input order, per the rules above. */
function eligiblePieces(unique: readonly CampPieceInput[]): CampPieceInput[] {
  const byId = new Map(unique.map((piece) => [piece.id, piece]));
  return unique.filter((piece) => {
    if (!isPresent(piece) || !hasArt(piece)) return false;
    // Identical decorations are ineligible: the answer would be ambiguous.
    if (unique.some((q) => q.id !== piece.id && q.name === piece.name && q.art === piece.art)) {
      return false;
    }
    // Alone in its spot: no stacking with another piece at the same spot.
    if (unique.some((q) => q.id !== piece.id && q.spot === piece.spot)) return false;
    // Overlapping no present piece; stale ids that resolve to nothing are dropped.
    const overlapsPresent = (piece.overlaps ?? []).some((id) => {
      const other = byId.get(id);
      return other !== undefined && isPresent(other);
    });
    return !overlapsPresent;
  });
}

/**
 * The camp pieces a "What's Missing?" change may target: clearly visible,
 * distinct, alone in their spot and overlapping no present piece. Copies.
 */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  return eligiblePieces(collapsePieces(pieces)).map(copyPiece);
}

/** `random` picks an index; anything out of [0, 1) is clamped into bounds. */
function pickIndex(length: number, random: () => number): number {
  const r = random();
  if (!Number.isFinite(r)) return 0;
  const index = Math.floor(r * length);
  return Math.max(0, Math.min(length - 1, index));
}

function pickOne(list: readonly CampPieceInput[], random: () => number): CampPieceInput {
  const piece = list[pickIndex(list.length, random)];
  if (piece === undefined) throw new Error("whats-missing: picked from an empty list");
  return piece;
}

/** Two distinct pieces: the second is picked from the rest, so never the first. */
function pickTwo(
  list: readonly CampPieceInput[],
  random: () => number,
): [CampPieceInput, CampPieceInput] {
  const first = pickOne(list, random);
  const second = pickOne(
    list.filter((piece) => piece.id !== first.id),
    random,
  );
  return [first, second];
}

/**
 * The first `emptySpots` entry no input piece occupies. A spot any piece
 * holds — visible or not, including a mover's own spot — is occupied and does
 * not count, so a move never stacks two pieces or re-lands where it started.
 */
function firstEmptySpot(
  unique: readonly CampPieceInput[],
  emptySpots: readonly string[],
): string | null {
  const occupied = new Set(unique.map((piece) => piece.spot));
  for (const spot of emptySpots) {
    if (!occupied.has(spot)) return spot;
  }
  return null;
}

/**
 * Build one "What's Missing?" round on copies of the camp. Easy (the
 * default) removes exactly one eligible piece. Harder needs at least five
 * eligible pieces and otherwise falls back to an easy round: two removals by
 * default, a move to the first genuinely empty `emptySpots` entry (two
 * removals when there is none), or a swap of two pieces' spots, both answers.
 * Refuses with `too-few-pieces` below three eligible pieces.
 */
export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingOptions = {},
): WhatsMissingResult {
  const unique = collapsePieces(pieces);
  const eligible = eligiblePieces(unique);
  if (eligible.length < 3) {
    return { ok: false, reason: "too-few-pieces", have: eligible.length };
  }

  const random = options.random ?? Math.random;
  const changeKind = options.changeKind ?? "removed";
  // A harder round needs five eligible pieces; a sparser camp plays easy.
  const harder = options.difficulty === "harder" && eligible.length >= 5;
  const difficulty: WhatsMissingDifficulty = harder ? "harder" : "easy";

  const before = unique.map(copyPiece);
  let after: CampPieceInput[];
  let changes: WhatsMissingChange[];

  if (!harder) {
    // Easy: exactly one removal, whatever changeKind was asked for.
    const target = pickOne(eligible, random);
    changes = [{ kind: "removed", pieceIds: [target.id], answerIds: [target.id] }];
    after = unique.filter((piece) => piece.id !== target.id).map(copyPiece);
  } else if (changeKind === "moved") {
    const toSpot = firstEmptySpot(unique, options.emptySpots ?? []);
    if (toSpot === null) {
      // No genuinely empty spot: fall back to two removals.
      const [a, b] = pickTwo(eligible, random);
      changes = [
        { kind: "removed", pieceIds: [a.id], answerIds: [a.id] },
        { kind: "removed", pieceIds: [b.id], answerIds: [b.id] },
      ];
      after = unique.filter((piece) => piece.id !== a.id && piece.id !== b.id).map(copyPiece);
    } else {
      const target = pickOne(eligible, random);
      changes = [
        {
          kind: "moved",
          pieceIds: [target.id],
          answerIds: [target.id],
          fromSpot: target.spot,
          toSpot,
        },
      ];
      after = unique.map((piece) => {
        const copy = copyPiece(piece);
        if (piece.id === target.id) copy.spot = toSpot;
        return copy;
      });
    }
  } else if (changeKind === "swapped") {
    const [a, b] = pickTwo(eligible, random);
    changes = [{ kind: "swapped", pieceIds: [a.id, b.id], answerIds: [a.id, b.id] }];
    after = unique.map((piece) => {
      const copy = copyPiece(piece);
      if (piece.id === a.id) copy.spot = b.spot;
      else if (piece.id === b.id) copy.spot = a.spot;
      return copy;
    });
  } else {
    // Harder, removed (the default): two removals, each its own change.
    const [a, b] = pickTwo(eligible, random);
    changes = [
      { kind: "removed", pieceIds: [a.id], answerIds: [a.id] },
      { kind: "removed", pieceIds: [b.id], answerIds: [b.id] },
    ];
    after = unique.filter((piece) => piece.id !== a.id && piece.id !== b.id).map(copyPiece);
  }

  // Every change names its valid answers; the round's answers are their union.
  const answers = [...new Set(changes.flatMap((change) => change.answerIds))];
  return { ok: true, round: { before, after, changes, answers, difficulty } };
}
