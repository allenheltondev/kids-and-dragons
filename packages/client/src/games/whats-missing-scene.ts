/**
 * What's Missing? (#810, epic #801): two views of camp, as it stands and with
 * something changed, for a kid to spot the difference.
 *
 * It only ever works on a copy. The caller hands over what the selected
 * crew's camp shows now, changes still waiting to sync included, and gets
 * back views that share nothing with it or with each other. Nothing here
 * reads or writes a store, the phone's storage or the network, so a round
 * cannot touch the real layout, drop a waiting edit or queue a new one.
 *
 * A change is fair when a kid can name it from the two pictures alone. So the
 * only pieces ever changed are clearly visible, look like no other, have their
 * spot to themselves and overlap nothing, and a piece only goes where the
 * scene has a spot for it. Everything else is the same in both views, the
 * friends who are out included: they take turns at camp (docs/camp.md §4.4),
 * and one coming or going would be a second difference with no right answer.
 *
 * A harder round needs more pieces to choose from. A sparse camp gets the easy
 * round instead, and one with next to nothing in it is refused, saying how
 * many pieces it has.
 */

import type { CampGameEntryKind } from "./camp-game-catalog";

/** One thing standing in the camp picture: a catalog entry (camp-game-catalog.ts), say, with its `spot` added. */
export interface CampPieceInput {
  id: string;
  name: string;
  /** Its picture, or null while it has none. */
  art: string | null;
  /** Where it stands: a shared hotspot's id, or a friend's place by the fire. */
  spot: string;
  /** False when a kid could not make it out. It still counts as being there, so leave out what is packed away. */
  visible?: boolean;
  /** Ids of the pieces it stands in front of or behind, at the size the camp is drawn. Either of the two may say so. */
  overlaps?: string[];
  /** What the catalog calls it. A `friend` is in both views and never the change. */
  kind?: CampGameEntryKind;
}

export type WhatsMissingDifficulty = "easy" | "harder";
export type WhatsMissingChangeKind = "removed" | "moved" | "swapped";

/** One difference between the two views. */
export interface WhatsMissingChange {
  kind: WhatsMissingChangeKind;
  /** What changed: one piece, or the two that swapped. */
  pieceIds: string[];
  /** Every piece that is a right answer to this change. Either one is, for a swap. */
  answerIds: string[];
  /** Where the piece stood before (the first of the two, for a swap). */
  fromSpot?: string;
  /** Where it stands after, absent when it is gone. The other half of a swap goes the opposite way. */
  toSpot?: string;
}

export interface WhatsMissingRound {
  /** The camp as it was handed over. */
  before: CampPieceInput[];
  /** The same camp with `changes` made, and nothing else different. */
  after: CampPieceInput[];
  changes: WhatsMissingChange[];
  /** Every right answer, over all the changes. */
  answers: string[];
  /** What was dealt: easy, where a harder round was asked of a sparse camp. */
  difficulty: WhatsMissingDifficulty;
}

export type WhatsMissingResult =
  | { ok: true; round: WhatsMissingRound }
  /** `have`: how many pieces could fairly have been changed. */
  | { ok: false; reason: "too-few-pieces"; have: number };

export interface WhatsMissingOptions {
  /** Easy, the default, takes one thing away. */
  difficulty?: WhatsMissingDifficulty;
  /** What a harder round does: takes two things away unless told otherwise. */
  changeKind?: WhatsMissingChangeKind;
  /** Spots of this scene with room for any of its pieces, best first. One that something stands at already is passed over. */
  emptySpots?: readonly string[];
  /** From 0 up to 1, like `Math.random`, the default. */
  random?: () => number;
}

/** With fewer fair pieces than this there is no round. */
export const WHATS_MISSING_MIN_PIECES = 3;
/** A harder round changes as many as two, so it needs this many for most of them to stay put. */
export const WHATS_MISSING_HARDER_PIECES = 5;

/** A deep copy of the camp, each id once: where one repeats, the first is kept. */
function campCopy(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const byId = new Map<string, CampPieceInput>();
  for (const piece of pieces) if (!byId.has(piece.id)) byId.set(piece.id, structuredClone(piece));
  return [...byId.values()];
}

/** Whether the two look alike, stand at one spot, or one hides part of the other. */
function confusable(a: CampPieceInput, b: CampPieceInput): boolean {
  const twins = a.name === b.name && a.art === b.art;
  const overlapping = (a.overlaps ?? []).includes(b.id) || (b.overlaps ?? []).includes(a.id);
  return twins || overlapping || a.spot === b.spot;
}

/** The pieces a round may fairly change, as copies, in the order given. */
export function eligibleWhatsMissingPieces(pieces: readonly CampPieceInput[]): CampPieceInput[] {
  const camp = campCopy(pieces);
  return camp.filter(
    (piece) =>
      piece.visible !== false &&
      Boolean(piece.art) &&
      piece.kind !== "friend" &&
      !camp.some((other) => other !== piece && confusable(piece, other)),
  );
}

/**
 * One round over a copy of the camp, or how many fair pieces it has when that
 * is too few. A move with no empty spot to go to takes two things away instead.
 */
export function createWhatsMissingRound(pieces: readonly CampPieceInput[], options: WhatsMissingOptions = {}): WhatsMissingResult {
  const before = campCopy(pieces);
  const pool = eligibleWhatsMissingPieces(before);
  if (pool.length < WHATS_MISSING_MIN_PIECES) return { ok: false, reason: "too-few-pieces", have: pool.length };

  const random = options.random ?? Math.random;
  /** One of `from`, taken out of the pool so nothing else in this round changes it too. */
  const draw = (from: readonly CampPieceInput[] = pool): CampPieceInput => {
    const piece = from[Math.min(Math.floor(random() * from.length), from.length - 1)]!;
    pool.splice(pool.indexOf(piece), 1);
    return piece;
  };
  const difficulty = options.difficulty === "harder" && pool.length >= WHATS_MISSING_HARDER_PIECES ? "harder" : "easy";
  const emptySpot = options.emptySpots?.find((spot) => !before.some((piece) => piece.spot === spot));

  let changes: WhatsMissingChange[];
  if (difficulty === "easy") {
    changes = [removal(draw())];
  } else if (options.changeKind === "swapped") {
    const first = draw();
    // Two with the same picture would trade places and look just as they did, so the other has one of its own if any does.
    const others = pool.filter((piece) => piece.art !== first.art);
    changes = [swap(first, draw(others.length > 0 ? others : pool))];
  } else if (options.changeKind === "moved" && emptySpot !== undefined) {
    changes = [move(draw(), emptySpot)];
  } else {
    changes = [removal(draw()), removal(draw())];
  }

  return {
    ok: true,
    round: { before, after: withChanges(before, changes), changes, answers: changes.flatMap((change) => change.answerIds), difficulty },
  };
}

const removal = ({ id, spot }: CampPieceInput): WhatsMissingChange => ({ kind: "removed", pieceIds: [id], answerIds: [id], fromSpot: spot });

const move = ({ id, spot }: CampPieceInput, toSpot: string): WhatsMissingChange => ({ kind: "moved", pieceIds: [id], answerIds: [id], fromSpot: spot, toSpot });

const swap = (a: CampPieceInput, b: CampPieceInput): WhatsMissingChange => ({
  kind: "swapped",
  pieceIds: [a.id, b.id],
  answerIds: [a.id, b.id],
  fromSpot: a.spot,
  toSpot: b.spot,
});

/** A copy of the camp with the changes made, every other piece as it was and in its place. */
function withChanges(camp: readonly CampPieceInput[], changes: readonly WhatsMissingChange[]): CampPieceInput[] {
  // Where each changed piece stands now, or undefined when it is gone.
  const spots = new Map<string, string | undefined>();
  for (const { pieceIds: [first, other], fromSpot, toSpot } of changes) {
    spots.set(first!, toSpot);
    if (other !== undefined) spots.set(other, fromSpot);
  }
  return campCopy(camp).flatMap((piece) => {
    if (!spots.has(piece.id)) return [piece];
    const spot = spots.get(piece.id);
    return spot === undefined ? [] : [{ ...piece, spot }];
  });
}
