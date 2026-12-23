/**
 * What's Missing? — the round builder for the camp game (#810, epic #801).
 *
 * One pure projection of the selected crew's camp pieces into a before and an
 * after view of the same camp, with a small, fair change between them: a
 * piece removed, moved or swapped. The real camp layout and any edits waiting
 * to sync are never touched — the input is read, never mutated, and every
 * piece a round hands back is a copy (epic #801: play never edits the real
 * camp, and queues no sync work).
 *
 * Fairness rules, so a kid can actually spot the change:
 *
 * - A piece is a change target only when it is clearly visible (`visible`
 *   not false, with art), looks distinct (no other piece shares its name and
 *   art, so identical decorations are never targets), stands alone at its
 *   spot, and overlaps no piece that is present.
 * - Fewer than three eligible pieces refuses the round (`too-few-pieces`)
 *   rather than dealing an ambiguous one; a harder round wants five and
 *   falls back to an easy one-removal round in a sparse camp.
 * - Unrelated pieces are held still: `after` differs from `before` only by
 *   the declared changes, so rotating friends and every other detail stay
 *   exactly as they were.
 *
 * Duplicate ids collapse (first wins). Target choice goes through the
 * injected `random`, so a round is reproducible from its seed.
 */

export interface CampPieceInput {
  id: string;
  name: string;
  art: string | null;
  spot: string;
  visible?: boolean;
  overlaps?: string[];
}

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
  difficulty: "easy" | "harder";
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

export interface WhatsMissingOptions {
  difficulty?: "easy" | "harder";
  changeKind?: WhatsMissingChangeKind;
  emptySpots?: string[];
  random?: () => number;
}

/** One copy of a piece, `overlaps` copied too so nothing shared is handed out. */
function copyPiece(piece: CampPieceInput): CampPieceInput {
  return { ...piece, ...(piece.overlaps ? { overlaps: [...piece.overlaps] } : {}) };
}

/** The input with duplicate ids collapsed, first wins, every piece a copy. */
function distinctPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const seen = new Set<string>();
  const out: CampPieceInput[] = [];
  for (const piece of pieces) {
    if (seen.has(piece.id)) continue;
    seen.add(piece.id);
    out.push(copyPiece(piece));
  }
  return out;
}

/**
 * The pieces a change may target: clearly visible, looking distinct, alone at
 * their spot and overlapping nothing present. Returns copies.
 */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const all = distinctPieces(pieces);
  const presentIds = new Set(all.map((piece) => piece.id));

  const lookCounts = new Map<string, number>();
  const spotCounts = new Map<string, number>();
  for (const piece of all) {
    const look = `${piece.name}${piece.art ?? ""}`;
    lookCounts.set(look, (lookCounts.get(look) ?? 0) + 1);
    spotCounts.set(piece.spot, (spotCounts.get(piece.spot) ?? 0) + 1);
  }

  return all.filter((piece) => {
    if (piece.visible === false) return false;
    if (!piece.art || piece.art.length === 0) return false;
    // Identical decorations: another piece with the same name and art means
    // neither can be told apart, so neither is a target.
    if ((lookCounts.get(`${piece.name}${piece.art}`) ?? 0) > 1) return false;
    if ((spotCounts.get(piece.spot) ?? 0) > 1) return false;
    if (piece.overlaps?.some((id) => presentIds.has(id))) return false;
    return true;
  });
}

/** `count` distinct indices into a list of `total`, chosen through `random`. */
function pickIndices(count: number, total: number, random: () => number): number[] {
  const available = Array.from({ length: total }, (_, index) => index);
  const picked: number[] = [];
  for (let i = 0; i < count && available.length > 0; i++) {
    const at = Math.min(Math.floor(random() * available.length), available.length - 1);
    const [index] = available.splice(at, 1);
    if (index !== undefined) picked.push(index);
  }
  return picked;
}

/**
 * Build one round: a `before` copy of every input piece and an `after` that
 * differs only by the declared changes. Refuses when fewer than three pieces
 * are eligible; a harder round needs five and falls back to an easy
 * one-removal round when the camp is sparse, and a move with no genuinely
 * empty spot falls back to two removals.
 */
export function createWhatsMissingRound(
  pieces: readonly CampPieceInput[],
  options: WhatsMissingOptions = {},
): WhatsMissingResult {
  const random = options.random ?? Math.random;
  const before = distinctPieces(pieces);
  const eligible = eligibleWhatsMissingPieces(before);

  if (eligible.length < 3) {
    return { ok: false, reason: "too-few-pieces", have: eligible.length };
  }

  // A harder round wants room for two changes; a sparse camp gets an easy one.
  const difficulty: "easy" | "harder" =
    options.difficulty === "harder" && eligible.length >= 5 ? "harder" : "easy";
  const changeKind: WhatsMissingChangeKind = difficulty === "harder" ? (options.changeKind ?? "removed") : "removed";

  const changes: WhatsMissingChange[] = [];

  if (difficulty === "easy") {
    const [index] = pickIndices(1, eligible.length, random);
    const target = index !== undefined ? eligible[index] : undefined;
    if (!target) return { ok: false, reason: "too-few-pieces", have: eligible.length };
    changes.push({ kind: "removed", pieceIds: [target.id], answerIds: [target.id], fromSpot: target.spot });
  } else if (changeKind === "moved") {
    const occupied = new Set(before.map((piece) => piece.spot));
    const toSpot = (options.emptySpots ?? []).find((spot) => !occupied.has(spot));
    if (toSpot === undefined) {
      // No genuinely empty spot: two removals instead, still a harder round.
      for (const index of pickIndices(2, eligible.length, random)) {
        const target = eligible[index];
        if (!target) continue;
        changes.push({ kind: "removed", pieceIds: [target.id], answerIds: [target.id], fromSpot: target.spot });
      }
    } else {
      const [index] = pickIndices(1, eligible.length, random);
      const target = index !== undefined ? eligible[index] : undefined;
      if (!target) return { ok: false, reason: "too-few-pieces", have: eligible.length };
      changes.push({
        kind: "moved",
        pieceIds: [target.id],
        answerIds: [target.id],
        fromSpot: target.spot,
        toSpot,
      });
    }
  } else if (changeKind === "swapped") {
    const indices = pickIndices(2, eligible.length, random);
    const first = indices.length > 0 ? eligible[indices[0]!] : undefined;
    const second = indices.length > 1 ? eligible[indices[1]!] : undefined;
    if (!first || !second) return { ok: false, reason: "too-few-pieces", have: eligible.length };
    changes.push({
      kind: "swapped",
      pieceIds: [first.id, second.id],
      answerIds: [first.id, second.id],
      fromSpot: first.spot,
      toSpot: second.spot,
    });
  } else {
    // "removed" (the default harder round): two removals.
    for (const index of pickIndices(2, eligible.length, random)) {
      const target = eligible[index];
      if (!target) continue;
      changes.push({ kind: "removed", pieceIds: [target.id], answerIds: [target.id], fromSpot: target.spot });
    }
  }

  // Apply the changes to the copies: removals drop the piece, a move and a
  // swap rewrite only the spots involved. Everything else is held still.
  const removedIds = new Set(changes.filter((c) => c.kind === "removed").flatMap((c) => c.pieceIds));
  const movedSpots = new Map<string, string>();
  for (const change of changes) {
    if (change.kind === "moved" && change.fromSpot !== undefined && change.toSpot !== undefined) {
      for (const id of change.pieceIds) movedSpots.set(id, change.toSpot);
    }
    if (change.kind === "swapped" && change.fromSpot !== undefined && change.toSpot !== undefined) {
      const [firstId, secondId] = change.pieceIds;
      if (firstId !== undefined) movedSpots.set(firstId, change.toSpot);
      if (secondId !== undefined) movedSpots.set(secondId, change.fromSpot);
    }
  }

  const finalAfter = before
    .filter((piece) => !removedIds.has(piece.id))
    .map((piece) => {
      const toSpot = movedSpots.get(piece.id);
      return toSpot !== undefined ? { ...piece, spot: toSpot, ...(piece.overlaps ? { overlaps: [...piece.overlaps] } : {}) } : copyPiece(piece);
    });

  const answers: string[] = [];
  for (const change of changes) {
    for (const id of change.answerIds) {
      if (!answers.includes(id)) answers.push(id);
    }
  }

  return {
    ok: true,
    round: { before, after: finalAfter, changes, answers, difficulty },
  };
}
