/**
 * What's Missing?, the puzzle itself (#810, epic #801): the crew's camp as it
 * was, the same camp with something changed, and which answers are right.
 *
 * Pure: pieces in, two views out, and both views are copies. Nothing here can
 * reach the crew's real layout or an edit waiting to sync, and nothing is
 * stored, queued or sent.
 *
 * Only a change a child could fairly spot is ever made. The piece is clearly
 * seen, looks like nothing else at camp, has its spot to itself and touches
 * nothing else in the picture. A camp with too few such pieces gets an easier
 * round, and then none, rather than an unfair one.
 *
 * Everything else is the same in both views, in the same order. That goes for
 * the friends too. They take turns at camp by themselves (docs/camp.md §4.4),
 * so the caller reads who is out once and passes them in with the pieces: a
 * friend is in both views, and is never the answer.
 */

import type { CampGameEntryKind } from "./camp-game-catalog";

/** With fewer pieces than this that may fairly change there is no round: the answer would give itself away. */
export const WHATS_MISSING_MIN_PIECES = 3;
/** With fewer than this, a harder round is played as an easy one. */
export const WHATS_MISSING_HARDER_MIN_PIECES = 5;

export type WhatsMissingDifficulty = "easy" | "harder";
export type WhatsMissingChangeKind = "removed" | "moved" | "swapped";

/** One thing in the camp picture: a catalog entry (`CampGameEntry`), and where it stands. */
export interface CampPieceInput {
  id: string;
  name: string;
  /** Its picture, or null when it has none. */
  art: string | null;
  /** Where it stands: a hotspot, or an id of its own for a place nothing else can be. */
  spot: string;
  /** False when it cannot clearly be seen. Absent, it can. */
  visible?: boolean;
  /**
   * Ids of the pieces its painting touches at the size the camp is drawn
   * (world/camp-boxes.ts `shapesOverlap`). It is enough for one of the two to
   * say so.
   */
  overlaps?: string[];
  /** What the catalog says it is. A friend is held still; anything else may change. */
  kind?: CampGameEntryKind;
}

export interface WhatsMissingChange {
  kind: WhatsMissingChangeKind;
  /** The piece that changed, or the two that swapped. */
  pieceIds: string[];
  /** The pieces it is right to name for this change: for a swap, either one. */
  answerIds: string[];
  /** Where the first of `pieceIds` stood before. */
  fromSpot?: string;
  /** Where it stands after; absent when it was removed. In a swap the second piece went the other way. */
  toSpot?: string;
}

export interface WhatsMissingRound {
  /** The camp as it was: every piece given, once each. */
  before: CampPieceInput[];
  /** The same camp after `changes`, with nothing else different. */
  after: CampPieceInput[];
  changes: WhatsMissingChange[];
  /** Every piece it is right to name, over all of `changes`. */
  answers: string[];
  /** The round that was made: easy, whatever was asked for, when the camp is too sparse for harder. */
  difficulty: WhatsMissingDifficulty;
}

export interface WhatsMissingOptions {
  /** Easy, the default, takes one piece away. */
  difficulty?: WhatsMissingDifficulty;
  /** What a harder round does: takes two pieces away (the default), moves one, or swaps two. */
  changeKind?: WhatsMissingChangeKind;
  /** Spots with room for a piece to move to, in the order to try them. One with something at it is passed over. */
  emptySpots?: readonly string[];
  /** From 0 up to 1, as `Math.random`: chooses which pieces change. */
  random?: () => number;
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  | { ok: false; reason: "too-few-pieces"; have: number };

/** A copy that shares nothing with the piece it was made from. */
const copyOf = (piece: CampPieceInput): CampPieceInput => ({
  ...piece,
  ...(piece.overlaps ? { overlaps: [...piece.overlaps] } : {}),
});

/** Each id once: the first piece to use it. */
function onePerId(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const first = new Map<string, CampPieceInput>();
  for (const piece of pieces) if (!first.has(piece.id)) first.set(piece.id, piece);
  return [...first.values()];
}

/** What tells a piece from the rest: two with one name and one picture are the same thing to a child. */
const lookOf = (piece: CampPieceInput): string => JSON.stringify([piece.name, piece.art]);

function tally(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/**
 * The pieces of `camp` (one per id) that may fairly change, in its order. A
 * twin or another piece at the spot rules a piece out wherever it is, seen or
 * not. A touch only counts between two pieces that are seen, since something
 * out of sight covers nothing, and then it rules out both.
 */
function fairToChange(camp: readonly CampPieceInput[]): CampPieceInput[] {
  const looks = tally(camp.map(lookOf));
  const spots = tally(camp.map((piece) => piece.spot));
  const seen = camp.filter((piece) => piece.visible !== false);
  const seenIds = new Set(seen.map((piece) => piece.id));
  const touching = new Set<string>();
  for (const piece of seen) {
    for (const other of piece.overlaps ?? []) {
      if (other !== piece.id && seenIds.has(other)) touching.add(piece.id).add(other);
    }
  }
  return seen.filter(
    (piece) =>
      piece.kind !== "friend" &&
      Boolean(piece.art) &&
      looks.get(lookOf(piece)) === 1 &&
      spots.get(piece.spot) === 1 &&
      !touching.has(piece.id),
  );
}

const removal = (piece: CampPieceInput): WhatsMissingChange => ({
  kind: "removed",
  pieceIds: [piece.id],
  answerIds: [piece.id],
  fromSpot: piece.spot,
});

const move = (piece: CampPieceInput, toSpot: string): WhatsMissingChange => ({
  kind: "moved",
  pieceIds: [piece.id],
  answerIds: [piece.id],
  fromSpot: piece.spot,
  toSpot,
});

const swap = (one: CampPieceInput, other: CampPieceInput): WhatsMissingChange => ({
  kind: "swapped",
  pieceIds: [one.id, other.id],
  answerIds: [one.id, other.id],
  fromSpot: one.spot,
  toSpot: other.spot,
});

/** A harder round's changes: the kind asked for, or two removals when a piece has nowhere empty to move to. */
function harderChanges(camp: readonly CampPieceInput[], draw: () => CampPieceInput, options: WhatsMissingOptions): WhatsMissingChange[] {
  if (options.changeKind === "swapped") return [swap(draw(), draw())];
  if (options.changeKind === "moved") {
    const taken = new Set(camp.map((piece) => piece.spot));
    const empty = options.emptySpots?.find((spot) => !taken.has(spot));
    if (empty !== undefined) return [move(draw(), empty)];
  }
  return [removal(draw()), removal(draw())];
}

/** A copy of `camp` with `changes` made to it, and everything else as it was. */
function changed(camp: readonly CampPieceInput[], changes: readonly WhatsMissingChange[]): CampPieceInput[] {
  // Where each changed piece ends up; null is nowhere.
  const endsAt = new Map<string, string | null>();
  for (const { kind, pieceIds, fromSpot = null, toSpot = null } of changes) {
    const [first, second] = pieceIds;
    if (first !== undefined) endsAt.set(first, toSpot);
    if (kind === "swapped" && second !== undefined) endsAt.set(second, fromSpot);
  }
  return camp
    .filter((piece) => endsAt.get(piece.id) !== null)
    .map((piece) => ({ ...copyOf(piece), spot: endsAt.get(piece.id) ?? piece.spot }));
}

/** Copies of the pieces a round may change, in the order given: what it takes to be one is at the top of this file. */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  return fairToChange(onePerId(pieces)).map(copyOf);
}

/**
 * One round: the camp before and after, what changed, and the right answers.
 * Refused, with how many pieces could fairly change, when that is fewer than
 * `WHATS_MISSING_MIN_PIECES`.
 */
export function createWhatsMissingRound(pieces: readonly CampPieceInput[], options: WhatsMissingOptions = {}): WhatsMissingResult {
  const camp = onePerId(pieces);
  const fair = fairToChange(camp);
  if (fair.length < WHATS_MISSING_MIN_PIECES) return { ok: false, reason: "too-few-pieces", have: fair.length };

  const { random = Math.random } = options;
  const undrawn = [...fair];
  /** The next piece to change, never one drawn already. A `random` that reaches 1 gets the last. */
  const draw = (): CampPieceInput => {
    const at = Math.min(undrawn.length - 1, Math.floor(random() * undrawn.length));
    return undrawn.splice(at, 1)[0]!;
  };

  const harder = options.difficulty === "harder" && fair.length >= WHATS_MISSING_HARDER_MIN_PIECES;
  const changes = harder ? harderChanges(camp, draw, options) : [removal(draw())];
  return {
    ok: true,
    round: {
      before: camp.map(copyOf),
      after: changed(camp, changes),
      changes,
      answers: [...new Set(changes.flatMap((change) => change.answerIds))],
      difficulty: harder ? "harder" : "easy",
    },
  };
}
